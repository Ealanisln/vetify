import { NextResponse } from 'next/server';
import { requireAuth } from '../../../lib/auth';
import { prisma } from '../../../lib/prisma';
import { checkCashRegisterLimit } from '../../../lib/plan-limits';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';
import { clinicDayRange, clinicToday } from '@/lib/clinic-timezone';
import { getTenantTimeZone } from '@/lib/tenant-timezone';

export async function GET(request: Request) {
  try {
    const { tenant } = await requireAuth();
    const { searchParams } = new URL(request.url);
    // SECURITY FIX: Always use authenticated tenant ID - never allow override via query params
    // This prevents users from accessing other tenants' data
    const tenantId = tenant.id;
    const locationId = searchParams.get('locationId') || undefined;
    const statusFilter = searchParams.get('status') || 'OPEN'; // Default: solo abiertas
    // Tope opcional (p. ej. status=CLOSED&limit=1 para el último cierre)
    const limitParam = searchParams.get('limit');
    const take = limitParam && /^[1-9]\d*$/.test(limitParam)
      ? Math.min(Number(limitParam), 100)
      : undefined;

    // scope=today: las cajas del día de la clínica. Una caja abierta cuenta
    // aunque se haya abierto otro día, porque sigue recibiendo ventas.
    let todayFilter = {};
    if (searchParams.get('scope') === 'today') {
      const timeZone = await getTenantTimeZone(tenantId);
      const { start, end } = clinicDayRange(clinicToday(timeZone), timeZone);
      const clinicDay = { gte: start, lte: end };
      todayFilter = {
        OR: [{ status: 'OPEN' as const }, { openedAt: clinicDay }, { closedAt: clinicDay }]
      };
    }

    // Buscar todas las cajas (filtradas por status)
    const drawers = await prisma.cashDrawer.findMany({
      where: {
        tenantId,
        ...(locationId && { locationId }),
        ...(statusFilter !== 'ALL' && { status: statusFilter as 'OPEN' | 'CLOSED' | 'RECONCILED' }),
        ...todayFilter
      },
      include: {
        openedBy: {
          select: { id: true, name: true }
        },
        closedBy: {
          select: { id: true, name: true }
        },
        location: {
          select: { id: true, name: true }
        }
      },
      // Las cerradas se ordenan por cierre: la primera es el cierre más reciente
      orderBy: statusFilter === 'CLOSED' ? { closedAt: 'desc' } : { openedAt: 'desc' },
      ...(take && { take })
    });

    // Obtener límites del plan
    const planLimits = await checkCashRegisterLimit(tenantId);

    // Serializar los valores Decimal a números
    const serializedDrawers = drawers.map(d => ({
      ...d,
      initialAmount: Number(d.initialAmount),
      finalAmount: d.finalAmount != null ? Number(d.finalAmount) : null,
      expectedAmount: d.expectedAmount != null ? Number(d.expectedAmount) : null,
      difference: d.difference != null ? Number(d.difference) : null
    }));

    return NextResponse.json({
      drawers: serializedDrawers,
      count: serializedDrawers.length,
      openCount: serializedDrawers.filter(d => d.status === 'OPEN').length,
      planLimits: {
        limit: planLimits.limit,
        current: planLimits.current,
        remaining: planLimits.remaining,
        canAdd: planLimits.canAdd
      },
      // Mantener compatibilidad con código existente
      drawer: serializedDrawers.find(d => d.status === 'OPEN') || null
    });
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Error en GET /api/caja:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 