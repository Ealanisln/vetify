import { NextResponse } from 'next/server';
import { requireAuth } from '../../../../lib/auth';
import { prisma } from '../../../../lib/prisma';
import { checkCashRegisterLimit, checkShiftManagementAccess } from '../../../../lib/plan-limits';
import { z } from 'zod';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';
import {
  nonNegativeAmountSchema,
  readJsonBody,
  requiredIdSchema,
  validationErrorResponse
} from '../validation';

const openDrawerSchema = z.object({
  tenantId: requiredIdSchema('Falta la clínica de la caja'),
  locationId: z.string().optional(),
  initialAmount: nonNegativeAmountSchema('El monto inicial'),
  staffId: z.string().optional()
});

export async function POST(request: Request) {
  try {
    const { user, tenant } = await requireAuth();
    const body = await readJsonBody(request);

    const { tenantId, locationId, initialAmount, staffId } = openDrawerSchema.parse(body);

    // Verificar que el tenant coincida
    if (tenantId !== tenant.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    // Verificar límite de cajas según el plan
    const limitCheck = await checkCashRegisterLimit(tenantId);
    if (!limitCheck.canAdd) {
      return NextResponse.json(
        {
          error: 'Has alcanzado el límite de cajas de tu plan',
          limit: limitCheck.limit,
          current: limitCheck.current,
          upgradeRequired: true
        },
        { status: 402 }
      );
    }

    // Una sola caja abierta por ubicación: la venta en efectivo se registra en
    // la caja abierta de su ubicación y con dos no se sabría en cuál entró el dinero.
    const alreadyOpen = await prisma.cashDrawer.findFirst({
      where: { tenantId, locationId: locationId || null, status: 'OPEN' },
      select: { id: true }
    });
    if (alreadyOpen) {
      return NextResponse.json(
        {
          error: 'Ya hay una caja abierta en esta ubicación. Ciérrala antes de abrir otra.',
          code: 'DRAWER_ALREADY_OPEN',
          drawerId: alreadyOpen.id
        },
        { status: 409 }
      );
    }

    // Validar el cajero seleccionado si se proporcionó
    let validatedStaffId: string | null = null;
    let cashierName = 'el cajero seleccionado';
    if (staffId) {
      const staff = await prisma.staff.findFirst({
        where: { id: staffId, tenantId, isActive: true }
      });
      if (!staff) {
        return NextResponse.json(
          { error: 'El cajero seleccionado no existe o no está activo' },
          { status: 400 }
        );
      }
      validatedStaffId = staffId;
      if (staff.name) cashierName = staff.name;
    }

    // Crear nueva caja (openedById siempre es el usuario autenticado)
    const drawer = await prisma.cashDrawer.create({
      data: {
        tenantId,
        ...(locationId && { locationId }),
        openedById: user.id, // Siempre el usuario que hizo clic
        initialAmount,
        status: 'OPEN',
        openedAt: new Date()
      },
      include: {
        openedBy: {
          select: { name: true }
        },
        location: {
          select: { id: true, name: true }
        }
      }
    });

    // Si se seleccionó un cajero y el tenant tiene acceso a turnos, crear turno automáticamente
    // El cajero solo queda registrado a través de su turno. Si el turno no se
    // crea, la respuesta lo dice para que la pantalla avise en vez de callarlo.
    let shift = null;
    let shiftNotice: string | null = null;
    if (validatedStaffId) {
      const hasShiftAccess = await checkShiftManagementAccess(tenantId);
      if (!hasShiftAccess) {
        shiftNotice = `La caja se abrió, pero ${cashierName} no quedó como cajero responsable: tu plan no incluye turnos de caja. Las ventas se registrarán sin cajero.`;
      } else {
        // Verificar que el cajero no tenga ya un turno activo
        const existingShift = await prisma.cashShift.findFirst({
          where: { cashierId: validatedStaffId, tenantId, status: 'ACTIVE' }
        });

        if (!existingShift) {
          shift = await prisma.cashShift.create({
            data: {
              tenantId,
              drawerId: drawer.id,
              cashierId: validatedStaffId,
              startingBalance: initialAmount,
              status: 'ACTIVE'
            },
            include: {
              cashier: { select: { id: true, name: true, position: true } }
            }
          });
        } else {
          shiftNotice = `La caja se abrió, pero ${cashierName} no quedó como cajero responsable: ya tiene un turno activo en otra caja. Termina ese turno e inicia uno en esta caja.`;
        }
      }
    }

    return NextResponse.json(
      { ...drawer, shift, ...(shiftNotice && { shiftNotice }) },
      { status: 201 }
    );
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    console.error('Error en POST /api/caja/open:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 