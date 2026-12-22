import { prisma } from './prisma';
import { SaleFormData, SaleWithDetails, CustomerSearchResult, ProductSearchResult } from '@/types';
import { triggerWebhookEvent } from './webhooks';
import { formatInTimeZone } from 'date-fns-tz';
import { clinicDayRange, clinicToday } from './clinic-timezone';
import { getTenantTimeZone } from './tenant-timezone';

export type SaleValidationCode =
  | 'NO_OPEN_DRAWER'
  | 'INVALID_QUANTITY'
  | 'PRODUCT_NOT_FOUND'
  | 'INSUFFICIENT_STOCK';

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
 * Generar número de venta único.
 * Formato: YYYYMMDD-HHMMSSmmm con la fecha y hora de la clínica (el servidor
 * corre en UTC y de noche el folio saldría con la fecha del día siguiente).
 */
export async function generateSaleNumber(tenantId: string): Promise<string> {
  return formatSaleNumber(new Date(), await getTenantTimeZone(tenantId));
}

function formatSaleNumber(instant: Date, timeZone: string): string {
  return formatInTimeZone(instant, timeZone, 'yyyyMMdd-HHmmssSSS');
}

/** Cantidad sin ceros de relleno: 3, 2.5 */
function formatQuantity(quantity: number): string {
  return String(Math.round(quantity * 100) / 100);
}

function insufficientStockMessage(name: string, available: number, requested: number): string {
  return `Stock insuficiente para "${name}": hay ${formatQuantity(available)} disponibles y se intentan vender ${formatQuantity(requested)}.`;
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

  // Una cantidad en cero o negativa sumaría stock y restaría del total
  for (const item of saleData.items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new SaleValidationError(
        'INVALID_QUANTITY',
        `La cantidad de "${item.description}" debe ser mayor a cero.`
      );
    }
  }

  // Unidades pedidas por producto (el carrito puede traer el mismo producto en varias líneas)
  const requestedByProduct = new Map<string, { quantity: number; description: string }>();
  for (const item of saleData.items) {
    if (item.type === 'product' && item.itemId) {
      const previous = requestedByProduct.get(item.itemId);
      requestedByProduct.set(item.itemId, {
        quantity: (previous?.quantity ?? 0) + item.quantity,
        description: previous?.description ?? item.description
      });
    }
  }

  const timeZone = await getTenantTimeZone(tenantId);

  const sale = await prisma.$transaction(async (tx) => {
    // No vender más de lo que hay: se valida antes de escribir nada
    if (requestedByProduct.size > 0) {
      const stockItems = await tx.inventoryItem.findMany({
        where: { id: { in: [...requestedByProduct.keys()] }, tenantId },
        select: { id: true, name: true, quantity: true }
      });
      const stockById = new Map(stockItems.map(stockItem => [stockItem.id, stockItem]));
      const shortages: string[] = [];

      for (const [itemId, requested] of requestedByProduct) {
        const stockItem = stockById.get(itemId);
        if (!stockItem) {
          throw new SaleValidationError(
            'PRODUCT_NOT_FOUND',
            `El producto "${requested.description}" ya no está en el inventario. Quítalo del carrito e intenta de nuevo.`
          );
        }
        const available = Number(stockItem.quantity);
        if (requested.quantity > available) {
          shortages.push(insufficientStockMessage(stockItem.name, available, requested.quantity));
        }
      }

      if (shortages.length > 0) {
        throw new SaleValidationError('INSUFFICIENT_STOCK', shortages.join(' '));
      }
    }

    const saleNumber = formatSaleNumber(new Date(), timeZone);

    // Caja abierta de la ubicación y su turno activo. La venta en efectivo se
    // registra en esa caja y en ese turno; el cajero del turno queda en la venta.
    // Una caja abierta acepta ventas hasta que se cierra, sin importar cuándo se abrió.
    const currentDrawer = await tx.cashDrawer.findFirst({
      where: {
        tenantId,
        ...(saleData.locationId && { locationId: saleData.locationId }),
        status: 'OPEN'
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
        // Descuento condicionado a que siga habiendo existencia: si otra venta
        // se llevó las unidades entre la validación y este punto, no descuenta
        // nada y la transacción completa se revierte.
        const discounted = await tx.inventoryItem.updateMany({
          where: {
            id: item.itemId,
            tenantId,
            quantity: { gte: item.quantity }
          },
          data: {
            quantity: { decrement: item.quantity }
          }
        });

        if (discounted.count === 0) {
          throw new SaleValidationError(
            'INSUFFICIENT_STOCK',
            `Stock insuficiente para "${item.description}": las existencias cambiaron mientras se procesaba la venta. Revisa el carrito e intenta de nuevo.`
          );
        }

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
  // Día y mes de la clínica, no del servidor (UTC)
  const timeZone = await getTenantTimeZone(tenantId);
  const clinicDate = clinicToday(timeZone);
  const [year, month] = clinicDate.split('-').map(Number);
  const firstOfMonth = (y: number, m: number) =>
    new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);

  const todayRange = clinicDayRange(clinicDate, timeZone);
  const today = todayRange.start;
  const tomorrow = new Date(todayRange.end.getTime() + 1);

  const thisMonth = clinicDayRange(firstOfMonth(year, month), timeZone).start;
  const nextMonth = clinicDayRange(firstOfMonth(year, month + 1), timeZone).start;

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