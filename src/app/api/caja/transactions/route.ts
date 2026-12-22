import { NextResponse } from 'next/server';
import { requireAuth } from '../../../../lib/auth';
import { prisma } from '../../../../lib/prisma';
import { parsePagination } from '../../../../lib/security/validation-schemas';
import { clinicDayRange, clinicToday } from '@/lib/clinic-timezone';
import { getTenantTimeZone } from '@/lib/tenant-timezone';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';
import { z } from 'zod';
import { requirePermission } from '@/lib/auth';
import {
  MANUAL_CASH_MOVEMENT_TYPES,
  expectedCash,
  roundMoney,
  summarizeCashMovements
} from '@/lib/cash-reconciliation';
import { formatMoney } from '@/lib/currency';
import { getTenantCurrencyCode } from '@/lib/tenant-currency';
import {
  positiveAmountSchema,
  readJsonBody,
  requiredIdSchema,
  validationErrorResponse
} from '../validation';

interface TransactionData {
  id: string;
  type: string;
  amount: number;
  paymentMethod: string;
  description: string;
  customerName: string;
  createdAt: Date;
  status: string;
  saleId: string | null;
}

export async function GET(request: Request) {
  try {
    const { tenant } = await requireAuth();
    const { searchParams } = new URL(request.url);
    // SECURITY FIX: Always use authenticated tenant ID - never allow override via query params
    const tenantId = tenant.id;
    const locationId = searchParams.get('locationId') || undefined;
    const drawerId = searchParams.get('drawerId') || undefined; // Filtrar por caja específica
    // SECURITY FIX: Use validated pagination with enforced limits
    const { limit } = parsePagination(searchParams);
    const summary = searchParams.get('summary') === 'true';

    // Si solo quieren el resumen
    if (summary) {
      // "Del día" es el día de la clínica, no el del servidor (UTC)
      const timeZone = await getTenantTimeZone(tenantId);
      const { start: dayStart, end: dayEnd } = clinicDayRange(clinicToday(timeZone), timeZone);

      // Obtener caja (por ID específico o la más reciente)
      const currentDrawer = drawerId
        ? await prisma.cashDrawer.findFirst({
            where: { id: drawerId, tenantId }
          })
        : await prisma.cashDrawer.findFirst({
            where: {
              tenantId,
              ...(locationId && { locationId }),
              status: 'OPEN'
            },
            orderBy: { openedAt: 'desc' }
          });

      if (!currentDrawer) {
        return NextResponse.json({
          totalSales: 0,
          totalCash: 0,
          totalCard: 0,
          transactionCount: 0,
          totalCashIn: 0,
          totalCashOut: 0,
          expectedCash: 0
        });
      }

      // Movimientos de la caja por tipo: ventas en efectivo, entradas, salidas,
      // devoluciones y ajustes. El esperado sale de todos, igual que en el cierre.
      const drawerMovements = await prisma.cashTransaction.groupBy({
        by: ['type'],
        where: { drawerId: currentDrawer.id },
        _sum: { amount: true }
      });
      const movementTotals = summarizeCashMovements(drawerMovements);
      const totalCashSales = roundMoney(
        drawerMovements
          .filter(group => group.type === 'SALE_CASH')
          .reduce((sum, group) => sum + Number(group._sum.amount || 0), 0)
      );

      // Obtener pagos con tarjeta del día (filtrados por ubicación si aplica)
      const cardPayments = await prisma.salePayment.aggregate({
        where: {
          paymentMethod: {
            in: ['CREDIT_CARD', 'DEBIT_CARD']
          },
          paymentDate: {
            gte: dayStart,
            lte: dayEnd
          },
          sale: {
            tenantId,
            status: { in: ['COMPLETED', 'PAID'] },
            ...(locationId && { locationId })
          }
        },
        _sum: {
          amount: true
        }
      });

      // Obtener total de ventas del día (filtradas por ubicación si aplica)
      const totalSales = await prisma.sale.aggregate({
        where: {
          tenantId,
          status: { in: ['COMPLETED', 'PAID'] },
          createdAt: {
            gte: dayStart,
            lte: dayEnd
          },
          ...(locationId && { locationId })
        },
        _sum: {
          total: true
        },
        _count: {
          id: true
        }
      });

      return NextResponse.json({
        totalSales: Number(totalSales._sum.total || 0),
        totalCash: totalCashSales,
        totalCard: Number(cardPayments._sum.amount || 0),
        transactionCount: totalSales._count.id,
        // Entradas y salidas que no son ventas (depósitos, retiros, ajustes, devoluciones)
        totalCashIn: roundMoney(movementTotals.totalIncome - totalCashSales),
        totalCashOut: movementTotals.totalExpenses,
        // Efectivo que debe haber en la caja ahora mismo
        expectedCash: expectedCash(currentDrawer.initialAmount, drawerMovements)
      });
    }

    // Obtener transacciones recientes (combinando cash transactions y payments)
    // Obtener caja (por ID específico o la más reciente abierta)
    const currentDrawer = drawerId
      ? await prisma.cashDrawer.findFirst({
          where: { id: drawerId, tenantId }
        })
      : await prisma.cashDrawer.findFirst({
          where: {
            tenantId,
            ...(locationId && { locationId }),
            status: 'OPEN'
          },
          orderBy: { openedAt: 'desc' }
        });

    let transactions: TransactionData[] = [];

    if (currentDrawer) {
      // Obtener transacciones de caja
      const cashTransactions = await prisma.cashTransaction.findMany({
        where: {
          drawerId: currentDrawer.id
        },
        include: {
          SalePayment: {
            include: {
              sale: {
                include: {
                  customer: {
                    select: { name: true }
                  }
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: limit
      });

      transactions = cashTransactions.map(transaction => ({
        id: transaction.id,
        type: transaction.type,
        amount: Number(transaction.amount),
        paymentMethod: 'CASH',
        description: transaction.description || 'Transacción de caja',
        // Las entradas y salidas de efectivo no tienen cliente
        customerName: transaction.SalePayment
          ? transaction.SalePayment.sale.customer?.name || 'N/A'
          : '',
        createdAt: transaction.createdAt,
        status: 'COMPLETED',
        saleId: transaction.SalePayment?.sale.id || null
      }));
    }

    return NextResponse.json(transactions);
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Error en GET /api/caja/transactions:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

const cashMovementSchema = z.object({
  drawerId: requiredIdSchema('Indica la caja del movimiento'),
  type: z.enum(MANUAL_CASH_MOVEMENT_TYPES, {
    errorMap: () => ({ message: 'El tipo de movimiento debe ser entrada o salida de efectivo' })
  }),
  amount: positiveAmountSchema('El monto'),
  reason: z
    .string({
      required_error: 'Escribe el motivo del movimiento',
      invalid_type_error: 'Escribe el motivo del movimiento'
    })
    .trim()
    .min(1, 'Escribe el motivo del movimiento')
    .max(200, 'El motivo no puede tener más de 200 caracteres')
});

/** A movement the drawer cannot take; carries the answer for the client. */
class CashMovementError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

const toCents = (value: number) => Math.round(value * 100);

/**
 * POST /api/caja/transactions
 * Registers cash in (DEPOSIT) or cash out (WITHDRAWAL) on an open drawer, with
 * a reason. The close already counts both through the drawer's movements.
 */
export async function POST(request: Request) {
  try {
    // Mismo permiso con el que la pantalla habilita abrir y cerrar la caja
    const { user, tenant } = await requirePermission('sales', 'write');
    const tenantId = tenant.id;

    const { drawerId, type, amount, reason } = cashMovementSchema.parse(
      await readJsonBody(request)
    );

    const currencyCode = await getTenantCurrencyCode(tenantId);

    const { movement, balance } = await prisma.$transaction(async (tx) => {
      // Tocar la fila verifica que la caja sea de la clínica y siga abierta, y
      // la bloquea hasta terminar: dos retiros simultáneos se evalúan uno tras otro.
      const claimed = await tx.cashDrawer.updateMany({
        where: { id: drawerId, tenantId, status: 'OPEN' },
        data: { updatedAt: new Date() }
      });
      const drawer = claimed.count
        ? await tx.cashDrawer.findFirst({
            where: { id: drawerId, tenantId },
            select: { id: true, initialAmount: true }
          })
        : null;

      if (!drawer) {
        throw new CashMovementError(
          'DRAWER_NOT_OPEN',
          'La caja no existe o ya está cerrada. Abre una caja para registrar el movimiento.'
        );
      }

      const drawerMovements = await tx.cashTransaction.groupBy({
        by: ['type'],
        where: { drawerId: drawer.id },
        _sum: { amount: true }
      });
      const available = expectedCash(drawer.initialAmount, drawerMovements);

      if (type === 'WITHDRAWAL' && toCents(amount) > toCents(available)) {
        throw new CashMovementError(
          'INSUFFICIENT_CASH',
          `No se puede retirar ${formatMoney(amount, currencyCode)}: en la caja hay ${formatMoney(available, currencyCode)}.`,
          { available }
        );
      }

      const activeShift = await tx.cashShift.findFirst({
        where: { tenantId, drawerId: drawer.id, status: 'ACTIVE' },
        orderBy: { startedAt: 'desc' },
        select: { id: true }
      });

      const movement = await tx.cashTransaction.create({
        data: {
          drawerId: drawer.id,
          ...(activeShift && { shiftId: activeShift.id }),
          amount,
          type,
          description: reason,
          // Quién lo registró: el modelo no tiene columna propia para el usuario
          relatedId: user.id,
          relatedType: 'USER'
        }
      });

      return {
        movement,
        balance: roundMoney(type === 'DEPOSIT' ? available + amount : available - amount)
      };
    });

    return NextResponse.json(
      {
        id: movement.id,
        drawerId: movement.drawerId,
        shiftId: movement.shiftId ?? null,
        type: movement.type,
        amount: Number(movement.amount),
        description: movement.description,
        createdAt: movement.createdAt,
        balance
      },
      { status: 201 }
    );
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();

    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;

    if (error instanceof CashMovementError) {
      return NextResponse.json(
        { error: error.message, code: error.code, ...error.details },
        { status: 400 }
      );
    }

    if (error instanceof Error && error.message.includes('Access denied')) {
      return NextResponse.json(
        { error: 'No tienes permisos para registrar movimientos de caja' },
        { status: 403 }
      );
    }

    console.error('Error en POST /api/caja/transactions:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
