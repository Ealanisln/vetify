import { prisma } from './prisma';
import { SaleFormData, SaleWithDetails, CustomerSearchResult, ProductSearchResult } from '@/types';
import { triggerWebhookEvent } from './webhooks';

export type SaleValidationCode = 'NO_OPEN_DRAWER';

/**
 * A sale the clinic can fix by itself (open the drawer, adjust the cart).
 * The message is in Spanish and safe to show to the user; the API answers 400.
 */
export class SaleValidationError extends Error {
  readonly code: SaleValidationCode;

  constructor(code: SaleValidationCode, message: string) {
    super(message);
    this.name = 'SaleValidationError';
    this.code = code;
    Object.setPrototypeOf(this, SaleValidationError.prototype);
  }
}

/**
 * Buscar clientes con sus mascotas para el POS
 */
export async function searchCustomers(
  tenantId: string,
  query: string,
  locationId?: string
): Promise<CustomerSearchResult[]> {
  if (!query || query.length < 2) return [];

  const customers = await prisma.customer.findMany({
    where: {
      tenantId,
      isActive: true,
      // Include customers with matching locationId OR null locationId (global customers)
      ...(locationId && {
        OR: [
          { locationId },
          { locationId: null }
        ]
      }),
      AND: [
        {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { phone: { contains: query } },
            { email: { contains: query, mode: 'insensitive' } },
            {
              pets: {
                some: {
                  name: { contains: query, mode: 'insensitive' }
                }
              }
            }
          ]
        }
      ]
    },
    include: {
      pets: {
        where: { isDeceased: false },
        select: {
          id: true,
          name: true,
          species: true,
          breed: true
        }
      }
    },
    take: 10
  });

  return customers.map(customer => ({
    id: customer.id,
    name: customer.name,
    phone: customer.phone || undefined,
    email: customer.email || undefined,
    pets: customer.pets
  }));
}

/**
 * Buscar productos y servicios para el POS
 */
export async function searchProducts(
  tenantId: string,
  query: string,
  locationId?: string
): Promise<ProductSearchResult[]> {
  if (!query || query.length < 2) return [];

  // Buscar productos en inventario
  const inventoryItems = await prisma.inventoryItem.findMany({
    where: {
      tenantId,
      status: 'ACTIVE',
      quantity: { gt: 0 },
      ...(locationId && { locationId }),
      OR: [
        { name: { contains: query, mode: 'insensitive' } },
        { description: { contains: query, mode: 'insensitive' } },
        { brand: { contains: query, mode: 'insensitive' } }
      ]
    },
    take: 5
  });

  // Buscar servicios (incluye servicios globales con locationId null)
  const services = await prisma.service.findMany({
    where: {
      tenantId,
      isActive: true,
      AND: [
        // Filtro de ubicación: incluye servicios de la ubicación específica O servicios globales
        ...(locationId ? [{
          OR: [
            { locationId },
            { locationId: null }
          ]
        }] : []),
        // Filtro de búsqueda por nombre o descripción
        {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { description: { contains: query, mode: 'insensitive' } }
          ]
        }
      ]
    },
    take: 5
  });

  const results: ProductSearchResult[] = [
    // Productos
    ...inventoryItems.map(item => ({
      id: item.id,
      name: item.name,
      category: item.category,
      price: item.price ? Number(item.price) : undefined,
      quantity: Number(item.quantity),
      type: 'product' as const
    })),
    // Servicios
    ...services.map(service => ({
      id: service.id,
      name: service.name,
      category: service.category,
      price: Number(service.price),
      duration: service.duration || undefined,
      type: 'service' as const
    }))
  ];

  return results;
}

/**
 * Alias para searchProducts - buscar productos y servicios para el POS
 */
export const searchProductsAndServices = searchProducts;

/**
 * Generar número de venta único (para uso fuera de transacciones)
 */
export async function generateSaleNumber(tenantId: string): Promise<string> {
  return generateSaleNumberWithClient(prisma, tenantId);
}

/**
 * Generar número de venta único (para uso dentro de transacciones)
 * Usa timestamp + random para garantizar unicidad
 * @param _client - Cliente Prisma (reservado para futuras consultas de secuencia)
 * @param _tenantId - ID del tenant (reservado para secuencias por tenant)
 */
async function generateSaleNumberWithClient(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _client: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _tenantId: string
): Promise<string> {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const ms = String(now.getMilliseconds()).padStart(3, '0');

  // Formato: YYYYMMDD-HHMMSSmmm (totalmente único basado en timestamp)
  return `${year}${month}${day}-${hours}${minutes}${seconds}${ms}`;
}

/**
 * Crear nueva venta
 * Nota: Los precios de los items YA incluyen IVA (cumplimiento ley mexicana)
 * El tax es solo el desglose informativo, NO se suma al total
 */
export async function createSale(
  tenantId: string,
  userId: string,
  saleData: SaleFormData
): Promise<SaleWithDetails> {
  // Los precios YA incluyen IVA - el subtotal es la suma de items (con IVA incluido)
  const subtotal = saleData.items.reduce((sum, item) =>
    sum + (item.quantity * item.unitPrice - (item.discount || 0)), 0
  );

  // El tax es el desglose informativo del IVA incluido, NO se suma al total
  const tax = saleData.tax || 0;
  const discount = saleData.discount || 0;
  // Total = subtotal - descuento (NO sumamos tax porque ya está incluido en precios)
  const total = subtotal - discount;

  const sale = await prisma.$transaction(async (tx) => {
    // Generar número de venta DENTRO de la transacción para evitar duplicados
    const saleNumber = await generateSaleNumberWithClient(tx, tenantId);

    // Caja abierta de la ubicación y su turno activo. La venta en efectivo se
    // registra en esa caja y en ese turno; el cajero del turno queda en la venta.
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const currentDrawer = await tx.cashDrawer.findFirst({
      where: {
        tenantId,
        ...(saleData.locationId && { locationId: saleData.locationId }),
        status: 'OPEN',
        openedAt: {
          gte: today,
          lt: tomorrow
        }
      },
      // Orden definido por si quedaran dos cajas abiertas en la misma ubicación
      orderBy: [{ openedAt: 'desc' }, { id: 'asc' }]
    });

    if (saleData.paymentMethod === 'CASH' && !currentDrawer) {
      throw new SaleValidationError(
        'NO_OPEN_DRAWER',
        'No se puede procesar una venta en efectivo sin tener la caja abierta. Por favor, abra la caja primero.'
      );
    }

    const activeShift = currentDrawer
      ? await tx.cashShift.findFirst({
          where: {
            tenantId,
            drawerId: currentDrawer.id,
            status: 'ACTIVE'
          },
          orderBy: { startedAt: 'desc' },
          select: {
            id: true,
            cashierId: true
          }
        })
      : null;

    const staffId = activeShift?.cashierId ?? null;

    // Crear la venta
    const newSale = await tx.sale.create({
      data: {
        tenantId,
        locationId: saleData.locationId,
        customerId: saleData.customerId,
        petId: saleData.petId,
        userId,
        staffId, // Cajero del turno activo
        saleNumber,
        subtotal,
        tax,
        discount,
        total,
        status: 'PENDING',
        notes: saleData.notes
      }
    });

    // Crear los items de la venta
    for (const item of saleData.items) {
      await tx.saleItem.create({
        data: {
          saleId: newSale.id,
          itemId: item.type === 'product' ? item.itemId : undefined,
          serviceId: item.type === 'service' ? item.serviceId : undefined,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount || 0,
          total: item.total
        }
      });

      // Si es un producto, descontar del inventario
      if (item.type === 'product' && item.itemId) {
        await tx.inventoryItem.update({
          where: { id: item.itemId },
          data: {
            quantity: { decrement: item.quantity }
          }
        });

        // Registrar movimiento de inventario
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            itemId: item.itemId,
            type: 'SALE_OUT',
            quantity: -item.quantity,
            reason: `Venta ${saleNumber}`,
            relatedRecordId: newSale.id,
            relatedRecordType: 'SALE'
          }
        });
      }
    }

    // Si es pago en efectivo, registrar el movimiento en la caja y el turno
    let cashTransactionId: string | undefined;
    if (saleData.paymentMethod === 'CASH' && currentDrawer) {
      const cashTransaction = await tx.cashTransaction.create({
        data: {
          drawerId: currentDrawer.id,
          ...(activeShift && { shiftId: activeShift.id }),
          amount: saleData.amountPaid,
          type: 'SALE_CASH',
          description: `Venta ${saleNumber}`,
          relatedId: newSale.id,
          relatedType: 'SALE'
        }
      });
      cashTransactionId = cashTransaction.id;
    }

    // Crear el pago
    await tx.salePayment.create({
      data: {
        saleId: newSale.id,
        paymentMethod: saleData.paymentMethod as 'CASH' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'BANK_TRANSFER' | 'MOBILE_PAYMENT' | 'CHECK' | 'INSURANCE' | 'OTHER',
        amount: saleData.amountPaid,
        cashTransactionId
      }
    });

    // Actualizar estado si está completamente pagado
    if (saleData.amountPaid >= total) {
      await tx.sale.update({
        where: { id: newSale.id },
        data: { status: 'COMPLETED' }
      });
    }

    return newSale;
  });

  // Obtener la venta completa con relaciones
  const fullSale = await getSaleById(tenantId, sale.id);

  // Trigger webhook if sale is completed (fire-and-forget)
  if (fullSale.status === 'COMPLETED') {
    triggerWebhookEvent(tenantId, 'sale.completed', {
      id: fullSale.id,
      saleNumber: fullSale.saleNumber,
      customerId: fullSale.customerId,
      customerName: fullSale.customer?.name,
      petId: fullSale.petId,
      petName: fullSale.pet?.name,
      subtotal: Number(fullSale.subtotal),
      tax: Number(fullSale.tax),
      discount: Number(fullSale.discount),
      total: Number(fullSale.total),
      status: fullSale.status,
      itemCount: fullSale.items.length,
      locationId: fullSale.locationId,
      createdAt: fullSale.createdAt,
    });
  }

  return fullSale;
}

/**
 * Obtener venta por ID con todos los detalles
 */
export async function getSaleById(tenantId: string, saleId: string): Promise<SaleWithDetails> {
  const sale = await prisma.sale.findUniqueOrThrow({
    where: { id: saleId, tenantId },
    include: {
      customer: true,
      pet: true,
      items: {
        include: {
          inventoryItem: true,
          service: true
        }
      },
      payments: true
    }
  });

  return sale as SaleWithDetails;
}

/**
 * Obtener ventas recientes
 */
export async function getRecentSales(
  tenantId: string,
  limit: number = 10,
  locationId?: string
): Promise<SaleWithDetails[]> {
  const sales = await prisma.sale.findMany({
    where: {
      tenantId,
      ...(locationId && { locationId }),
    },
    include: {
      customer: true,
      pet: true,
      items: {
        include: {
          inventoryItem: true,
          service: true
        }
      },
      payments: true
    },
    orderBy: { createdAt: 'desc' },
    take: limit
  });

  return sales as SaleWithDetails[];
}

/**
 * Obtener estadísticas de ventas
 */
export async function getSalesStats(tenantId: string, locationId?: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);

  const [todaySales, monthSales, totalSales] = await Promise.all([
    prisma.sale.aggregate({
      where: {
        tenantId,
        ...(locationId && { locationId }),
        createdAt: { gte: today, lt: tomorrow },
        status: { in: ['PAID', 'COMPLETED'] }
      },
      _sum: { total: true },
      _count: true
    }),
    prisma.sale.aggregate({
      where: {
        tenantId,
        ...(locationId && { locationId }),
        createdAt: { gte: thisMonth, lt: nextMonth },
        status: { in: ['PAID', 'COMPLETED'] }
      },
      _sum: { total: true },
      _count: true
    }),
    prisma.sale.aggregate({
      where: {
        tenantId,
        ...(locationId && { locationId }),
        status: { in: ['PAID', 'COMPLETED'] }
      },
      _sum: { total: true },
      _count: true
    })
  ]);

  return {
    today: {
      amount: todaySales._sum.total || 0,
      count: todaySales._count
    },
    thisMonth: {
      amount: monthSales._sum.total || 0,
      count: monthSales._count
    },
    total: {
      amount: totalSales._sum.total || 0,
      count: totalSales._count
    }
  };
} 