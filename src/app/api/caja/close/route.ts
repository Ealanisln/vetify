import { NextResponse } from 'next/server';
import { requireAuth } from '../../../../lib/auth';
import { prisma } from '../../../../lib/prisma';
import { z } from 'zod';
import { roundMoney, summarizeCashMovements } from '@/lib/cash-reconciliation';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';
import {
  nonNegativeAmountSchema,
  readJsonBody,
  requiredIdSchema,
  validationErrorResponse
} from '../validation';

const closeDrawerSchema = z.object({
  tenantId: requiredIdSchema('Falta la clínica de la caja'),
  drawerId: requiredIdSchema('Indica la caja que se va a cerrar'), // Requerido: especificar cuál caja cerrar
  locationId: z.string().optional(), // Deprecated: solo para compatibilidad
  finalAmount: nonNegativeAmountSchema('El efectivo contado')
});

export async function POST(request: Request) {
  try {
    const { user, tenant } = await requireAuth();
    const body = await readJsonBody(request);

    const { tenantId, drawerId, finalAmount } = closeDrawerSchema.parse(body);

    // Verificar que el tenant coincida
    if (tenantId !== tenant.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    // Buscar la caja específica por drawerId
    const openDrawer = await prisma.cashDrawer.findFirst({
      where: {
        id: drawerId,
        tenantId,
        status: 'OPEN'
      }
    });

    if (!openDrawer) {
      return NextResponse.json(
        { error: 'No se encontró la caja especificada o ya está cerrada' },
        { status: 400 }
      );
    }

    const closedAt = new Date();

    const { closedDrawer, closedShiftsCount } = await prisma.$transaction(async (tx) => {
      // Esperado = monto inicial + movimientos de ESTA caja (no las ventas de la
      // ubicación por ventana de tiempo, que incluirían las de otra caja).
      const drawerMovements = await tx.cashTransaction.groupBy({
        by: ['type'],
        where: { drawerId: openDrawer.id },
        _sum: { amount: true }
      });

      const expectedAmount = roundMoney(
        Number(openDrawer.initialAmount) + summarizeCashMovements(drawerMovements).netTotal
      );
      const difference = roundMoney(finalAmount - expectedAmount);

      // Cerrar la caja
      const closedDrawer = await tx.cashDrawer.update({
        where: { id: openDrawer.id },
        data: {
          status: 'CLOSED',
          closedAt,
          closedById: user.id,
          finalAmount,
          expectedAmount,
          difference
        },
        include: {
          openedBy: {
            select: { name: true }
          },
          closedBy: {
            select: { name: true }
          }
        }
      });

      // Auto-cerrar los turnos activos de esta caja, cada uno contra sus propios movimientos
      const activeShifts = await tx.cashShift.findMany({
        where: {
          drawerId: openDrawer.id,
          status: 'ACTIVE'
        },
        select: { id: true, startingBalance: true }
      });

      for (const shift of activeShifts) {
        const shiftMovements = await tx.cashTransaction.groupBy({
          by: ['type'],
          where: { shiftId: shift.id },
          _sum: { amount: true }
        });

        const expectedBalance = roundMoney(
          Number(shift.startingBalance) + summarizeCashMovements(shiftMovements).netTotal
        );

        await tx.cashShift.update({
          where: { id: shift.id },
          data: {
            status: 'ENDED',
            endedAt: closedAt,
            endingBalance: finalAmount,
            expectedBalance,
            difference: roundMoney(finalAmount - expectedBalance)
          }
        });
      }

      return { closedDrawer, closedShiftsCount: activeShifts.length };
    });

    return NextResponse.json({
      ...closedDrawer,
      closedShiftsCount
    });
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    console.error('Error en POST /api/caja/close:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 