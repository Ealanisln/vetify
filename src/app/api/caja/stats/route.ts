import { NextResponse } from 'next/server';
import { getKindeServerSession } from '@kinde-oss/kinde-auth-nextjs/server';
import { prisma } from '../../../../lib/prisma';
import { findUserById } from '@/lib/db/queries/users';
import { staffAccessDeniedResponse } from '@/lib/staff-access';
import { CASH_INCOME_TYPES, roundMoney } from '@/lib/cash-reconciliation';
import { clinicDayRange, clinicToday } from '@/lib/clinic-timezone';
import { getTenantTimeZone } from '@/lib/tenant-timezone';

export async function GET() {
  try {
    const { getUser } = getKindeServerSession();
    const user = await getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // Obtener el tenant del usuario
    const userWithTenant = await findUserById(user.id);

    if (userWithTenant?.clinicAccess?.denied) {
      return staffAccessDeniedResponse();
    }

    if (!userWithTenant?.tenantId) {
      return NextResponse.json({ error: 'Usuario sin tenant' }, { status: 400 });
    }

    // Obtener cajón abierto actual
    const currentDrawer = await prisma.cashDrawer.findFirst({
      where: {
        tenantId: userWithTenant.tenantId,
        status: 'OPEN',
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (!currentDrawer) {
      return NextResponse.json({
        totalIncome: 0,
        totalExpenses: 0,
        netTotal: 0,
        transactionCount: 0,
        currentBalance: 0,
        isDrawerOpen: false,
      });
    }

    // Todos los movimientos del cajón: el saldo los cuenta completos aunque la
    // caja lleve abierta más de un día.
    const drawerTransactions = await prisma.cashTransaction.findMany({
      where: {
        drawerId: currentDrawer.id,
      },
    });

    const incomeOf = (list: typeof drawerTransactions) =>
      list
        .filter(t => CASH_INCOME_TYPES.includes(t.type))
        .reduce((sum, t) => sum + parseFloat(t.amount.toString()), 0);

    const expensesOf = (list: typeof drawerTransactions) =>
      list
        .filter(t => !CASH_INCOME_TYPES.includes(t.type))
        .reduce((sum, t) => sum + parseFloat(t.amount.toString()), 0);

    // "Del día" es el día de la clínica: el servidor corre en UTC y su día
    // cambia a las 18:00 de México.
    const timeZone = await getTenantTimeZone(userWithTenant.tenantId);
    const { start: startOfDay, end: endOfDay } = clinicDayRange(clinicToday(timeZone), timeZone);
    const transactions = drawerTransactions.filter(
      t => t.createdAt >= startOfDay && t.createdAt <= endOfDay
    );

    // Calcular estadísticas del día
    const totalIncome = roundMoney(incomeOf(transactions));
    const totalExpenses = roundMoney(expensesOf(transactions));
    const netTotal = roundMoney(totalIncome - totalExpenses);
    const transactionCount = transactions.length;

    // Calcular balance actual (inicial + todos los movimientos del cajón)
    const currentBalance = roundMoney(
      parseFloat(currentDrawer.initialAmount.toString()) +
        incomeOf(drawerTransactions) -
        expensesOf(drawerTransactions)
    );

    const stats = {
      totalIncome,
      totalExpenses,
      netTotal,
      transactionCount,
      currentBalance,
      isDrawerOpen: true,
    };

    return NextResponse.json(stats);
  } catch (error) {
    console.error('Error al obtener estadísticas de caja:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 