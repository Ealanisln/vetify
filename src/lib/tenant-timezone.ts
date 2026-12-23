import { prisma } from './prisma';
import { getClinicTimeZone } from './clinic-timezone';

/**
 * IANA timezone of a clinic, for server code that only has the tenant id.
 * Servers run in UTC: "today" for a clinic must be computed with this zone
 * (see clinic-timezone.ts), never with the server clock's calendar day.
 */
export async function getTenantTimeZone(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      countryCode: true,
      tenantSettings: { select: { timezone: true } },
    },
  });

  return getClinicTimeZone(tenant);
}
