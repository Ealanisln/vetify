import { prisma } from './prisma';

/** Window of the "Próximos a Vencer" card and of the Vencimientos tab. */
export const EXPIRING_SOON_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ExpiringInventoryItem {
  id: string;
  name: string;
  quantity: number;
  batchNumber: string | null;
  expirationDate: string;
}

/**
 * Active products that expire within the window, soonest first. Products that
 * already expired are included, as in the "Próximos a Vencer" count of
 * getInventoryStats: they still need someone to act on them.
 */
export async function getExpiringItems(
  tenantId: string,
  now: Date = new Date()
): Promise<ExpiringInventoryItem[]> {
  const items = await prisma.inventoryItem.findMany({
    where: {
      tenantId,
      status: 'ACTIVE',
      expirationDate: {
        lte: new Date(now.getTime() + EXPIRING_SOON_DAYS * DAY_MS),
      },
    },
    select: {
      id: true,
      name: true,
      quantity: true,
      batchNumber: true,
      expirationDate: true,
    },
    orderBy: { expirationDate: 'asc' },
  });

  return items
    .filter((item) => item.expirationDate !== null)
    .map((item) => ({
      id: item.id,
      name: item.name,
      quantity: Number(item.quantity),
      batchNumber: item.batchNumber,
      expirationDate: (item.expirationDate as Date).toISOString(),
    }));
}
