/**
 * @jest-environment node
 *
 * POST /api/medical/consultations, issue #299: the staff member a consultation
 * is saved under comes from the client, so it must belong to the clinic. The
 * route used to check `staffId` while storing `veterinarian_id`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';

// Run the handler directly, with the context the real wrapper would build
jest.mock('@/lib/security/api-middleware', () => ({
  createSensitiveDataHandler: (handler: any) => (req: any, context: any) => handler(req, context),
}));

const createConsultation = jest.fn();
jest.mock('@/lib/medical', () => ({
  createConsultation: (...args: unknown[]) => createConsultation(...args),
}));

import { POST } from '@/app/api/medical/consultations/route';

const TENANT_ID = 'tenant-1';
const body = {
  petId: 'pet-1',
  veterinarian_id: 'staff-of-another-clinic',
  reason: 'Control',
  diagnosis: 'Sano',
  treatment_plan: 'Ninguno',
};

const post = (data: Record<string, unknown>) =>
  (POST as any)({} as any, { body: data, tenantId: TENANT_ID, userId: 'user-1', tenant: {}, user: {} });

describe('POST /api/medical/consultations staff check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.pet.findFirst.mockResolvedValue({ id: 'pet-1', customer: { id: 'c1', name: 'Ana', tenantId: TENANT_ID } } as any);
    createConsultation.mockResolvedValue({ id: 'consultation-1' });
  });

  it('rejects a veterinarian_id that is not active staff of the clinic and stores nothing', async () => {
    prismaMock.staff.findFirst.mockResolvedValue(null);

    const res = await post(body);

    expect(res.status).toBe(404);
    expect(prismaMock.staff.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'staff-of-another-clinic', tenantId: TENANT_ID, isActive: true },
      })
    );
    expect(createConsultation).not.toHaveBeenCalled();
  });

  it('saves the consultation under a veterinarian_id that belongs to the clinic', async () => {
    prismaMock.staff.findFirst.mockResolvedValue({ id: 'staff-1' } as any);

    const res = await post({ ...body, veterinarian_id: 'staff-1' });

    expect(res.status).toBe(201);
    expect(createConsultation).toHaveBeenCalledWith(
      'pet-1',
      TENANT_ID,
      expect.objectContaining({ veterinarian_id: 'staff-1' })
    );
  });
});
