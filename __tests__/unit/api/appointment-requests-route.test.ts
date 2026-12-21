/**
 * @jest-environment node
 *
 * PATCH /api/appointment-requests/[id]: staff resolve a public booking
 * request. Needs the appointments write permission and never leaves the
 * caller's clinic.
 */
jest.mock('@/lib/auth', () => ({
  requirePermission: jest.fn(),
}));
jest.mock('@/lib/booking-requests', () => ({
  ...jest.requireActual('@/lib/booking-requests'),
  resolveBookingRequest: jest.fn(),
}));

import { requirePermission } from '@/lib/auth';
import { resolveBookingRequest } from '@/lib/booking-requests';
import { PATCH } from '@/app/api/appointment-requests/[id]/route';

const mockRequirePermission = requirePermission as jest.Mock;
const mockResolve = resolveBookingRequest as jest.Mock;

function patch(body: unknown, id = 'req-1') {
  const request = { json: () => Promise.resolve(body) } as unknown as Request;
  return PATCH(request, { params: Promise.resolve({ id }) });
}

describe('PATCH /api/appointment-requests/[id]', () => {
  let consoleSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRequirePermission.mockResolvedValue({ tenant: { id: 'tenant-1' } });
    mockResolve.mockResolvedValue(true);
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  it('asks for the appointments write permission', async () => {
    await patch({ action: 'attend' });

    expect(mockRequirePermission).toHaveBeenCalledWith('appointments', 'write');
  });

  it('resolves the request inside the caller clinic', async () => {
    const response = await patch({ action: 'discard' }, 'req-9');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(mockResolve).toHaveBeenCalledWith('tenant-1', 'req-9', 'discard');
  });

  it('answers 403 without the permission and changes nothing', async () => {
    mockRequirePermission.mockRejectedValue(
      new Error("Access denied. You don't have permission to write appointments.")
    );

    const response = await patch({ action: 'attend' });

    expect(response.status).toBe(403);
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it('rejects an unknown action', async () => {
    const response = await patch({ action: 'CONVERTED_TO_APPOINTMENT' });

    expect(response.status).toBe(400);
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it('answers 404 for a request of another clinic or one already resolved', async () => {
    mockResolve.mockResolvedValue(false);

    const response = await patch({ action: 'attend' });

    expect(response.status).toBe(404);
    expect((await response.json()).success).toBe(false);
  });

  it('answers 500 when the update fails', async () => {
    mockResolve.mockRejectedValue(new Error('db down'));

    const response = await patch({ action: 'attend' });

    expect(response.status).toBe(500);
  });
});
