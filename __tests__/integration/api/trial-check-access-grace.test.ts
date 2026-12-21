/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * @jest-environment node
 */
import { prismaMock } from '../../mocks/prisma';
import { NextRequest } from 'next/server';

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({
    getUser: jest.fn().mockResolvedValue({ id: 'user-1' }),
    isAuthenticated: jest.fn().mockResolvedValue(true),
  }),
}));

import { POST } from '@/app/api/trial/check-access/route';

const DAY = 24 * 60 * 60 * 1000;

const pastDueTenant = (daysSinceFailedRenewal: number, overrides = {}) => ({
  id: 'tenant-1',
  name: 'Test Clinic',
  subscriptionStatus: 'PAST_DUE',
  isTrialPeriod: false,
  trialEndsAt: null,
  // Stripe rolled the period forward before the charge failed
  subscriptionEndsAt: new Date(Date.now() + (30 - daysSinceFailedRenewal) * DAY),
  tenantSubscription: {
    status: 'PAST_DUE',
    currentPeriodStart: new Date(Date.now() - daysSinceFailedRenewal * DAY),
    currentPeriodEnd: new Date(Date.now() + (30 - daysSinceFailedRenewal) * DAY),
  },
  ...overrides,
});

const checkAccess = async (body: Record<string, string>) => {
  const request = new NextRequest('http://localhost:3000/api/trial/check-access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const response = await POST(request);
  return response.json();
};

describe('POST /api/trial/check-access — payment grace period', () => {
  beforeEach(() => {
    prismaMock.trialAccessLog.create.mockResolvedValue({} as any);
    // The signed-in user is the clinic owner (its first user): fixtures carry
    // no staff row, and only the owner may use a clinic without one
    prismaMock.user.findFirst.mockResolvedValue({ id: 'user-1' } as any);
    jest.spyOn(console, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('allows a PAST_DUE clinic within 7 days of the failed renewal', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', tenant: pastDueTenant(3) } as any);

    const data = await checkAccess({ feature: 'pets', action: 'create' });

    expect(data.allowed).toBe(true);
  });

  it('treats the grace period as a paid plan: premium features and no trial quota', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', tenant: pastDueTenant(3) } as any);
    prismaMock.pet.count.mockResolvedValue(9999);

    const premium = await checkAccess({ feature: 'inventory', action: 'view' });
    const overTrialQuota = await checkAccess({ feature: 'pets', action: 'create' });

    expect(premium.allowed).toBe(true);
    expect(overTrialQuota.allowed).toBe(true);
    expect(prismaMock.pet.count).not.toHaveBeenCalled();
  });

  it('denies a PAST_DUE clinic more than 7 days after the failed renewal', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', tenant: pastDueTenant(8) } as any);

    const data = await checkAccess({ feature: 'pets', action: 'create' });

    expect(data.allowed).toBe(false);
    expect(data.redirectTo).toBe('/precios');
  });

  it.each(['UNPAID', 'CANCELED'])('denies %s even right after the period started', async (subscriptionStatus) => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      tenant: pastDueTenant(1, { subscriptionStatus }),
    } as any);

    const data = await checkAccess({ feature: 'pets', action: 'create' });

    expect(data.allowed).toBe(false);
  });
});
