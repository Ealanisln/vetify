/**
 * @jest-environment node
 *
 * Issue #318: when the report query failed, the route answered with the raw
 * database error (query text, tenant and location ids) and the screen showed it.
 */

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
}));

jest.mock('@/lib/reports-location', () => ({
  getFullLocationReportsData: jest.fn(),
  getLocationRevenueAnalytics: jest.fn(),
  getLocationInventoryAnalytics: jest.fn(),
  getLocationPerformanceMetrics: jest.fn(),
  getLocationComparison: jest.fn(),
  validateLocationAccess: jest.fn(),
}));

jest.mock('@/lib/locations', () => ({
  getStaffLocationIds: jest.fn(),
}));

jest.mock('@/lib/reports-cache', () => ({
  getCachedLocationReport: jest.fn(),
  setCachedLocationReport: jest.fn(),
}));

import { NextRequest } from 'next/server';
import { GET } from '@/app/api/reports/location/route';
import { requireAuth } from '@/lib/auth';
import {
  getFullLocationReportsData,
  getLocationComparison,
  validateLocationAccess,
} from '@/lib/reports-location';
import { getStaffLocationIds } from '@/lib/locations';
import { getCachedLocationReport } from '@/lib/reports-cache';

const PRISMA_ERROR =
  'Invalid `prisma.appointment.count()` invocation:\n' +
  '{ where: { tenantId: "tenant-secret-id", locationId: "location-secret-id", status: "CANCELLED" } }\n' +
  'Invalid value for argument `status`. Expected AppointmentStatus.';

function request(query = '') {
  return new NextRequest(`http://localhost:3000/api/reports/location${query}`);
}

describe('GET /api/reports/location error handling (#318)', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    (requireAuth as jest.Mock).mockResolvedValue({
      tenant: { id: 'tenant-secret-id' },
      staff: { id: 'staff-1' },
    });
    (validateLocationAccess as jest.Mock).mockResolvedValue(true);
    (getStaffLocationIds as jest.Mock).mockResolvedValue([]);
    (getCachedLocationReport as jest.Mock).mockResolvedValue(null);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('answers 500 with a message for the user when the report query fails', async () => {
    (getFullLocationReportsData as jest.Mock).mockRejectedValue(new Error(PRISMA_ERROR));

    const response = await GET(request('?locationId=location-secret-id'));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe('No se pudo cargar el reporte. Intenta de nuevo en unos minutos.');
    expect(JSON.stringify(body)).not.toMatch(/prisma|tenant-secret-id|location-secret-id/i);
  });

  it('does not leak the database error in comparison mode either', async () => {
    (getLocationComparison as jest.Mock).mockRejectedValue(new Error(PRISMA_ERROR));

    const response = await GET(request('?compare=true&locationIds=a,b'));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(JSON.stringify(body)).not.toMatch(/prisma|tenant-secret-id/i);
  });

  it('still logs the original error on the server', async () => {
    (getFullLocationReportsData as jest.Mock).mockRejectedValue(new Error(PRISMA_ERROR));

    await GET(request());

    expect(consoleError).toHaveBeenCalledWith(
      'Error fetching location reports:',
      expect.objectContaining({ message: PRISMA_ERROR })
    );
  });

  it('keeps answering 403 when access is denied', async () => {
    (requireAuth as jest.Mock).mockRejectedValue(
      new Error('Access denied. Admin privileges required.')
    );

    const response = await GET(request());

    expect(response.status).toBe(403);
  });
});
