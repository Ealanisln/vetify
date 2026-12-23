/**
 * Shared cases for the SubscriptionNotifications hydration tests.
 *
 * /dashboard threw React error #418 (text mismatch) on every load: the notice
 * formatted its dates and counted its remaining days in the timezone of
 * whoever rendered it, UTC on the server and the browser's zone on the
 * client. The same cases run once per zone (see the two test files next to
 * this one) and must give the same text: the clinic's.
 */
import { renderToString } from 'react-dom/server';
import type { Tenant } from '@prisma/client';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));

jest.mock('@/lib/payments/actions', () => ({
  redirectToCustomerPortal: jest.fn(),
}));

 
import { SubscriptionNotifications } from '@/components/dashboard/SubscriptionNotifications';

const createTenant = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'tenant_123',
    name: 'Test Clinic',
    slug: 'test-clinic',
    countryCode: 'MX',
    planType: 'PROFESIONAL',
    planName: 'Plan Profesional',
    subscriptionStatus: 'TRIALING',
    isTrialPeriod: true,
    trialEndsAt: null,
    subscriptionEndsAt: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    status: 'ACTIVE',
    ...overrides,
  }) as unknown as Tenant;

/** Server markup as text: tags and React's text separators removed. */
function renderedText(tenant: Tenant): string {
  return renderToString(<SubscriptionNotifications tenant={tenant} />)
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}

export function describeSubscriptionNoticeInClinicTime(expectedOffsetMinutes: number) {
  describe('SubscriptionNotifications text follows the clinic calendar', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    const at = (now: string) => jest.useFakeTimers({ now: new Date(now) });

    it('runs in the timezone the file asks for', () => {
      expect(new Date('2026-12-22T18:00:00.000Z').getTimezoneOffset()).toBe(expectedOffsetMinutes);
    });

    it('active trial: end date and days left', () => {
      // Noon in Mexico City on Dec 22
      at('2026-12-22T18:00:00.000Z');
      // 21:00 on Jan 14 in Mexico City, already Jan 15 in UTC
      const text = renderedText(createTenant({ trialEndsAt: new Date('2027-01-15T03:00:00.000Z') }));

      expect(text).toContain('hasta el 14 enero 2027');
      expect(text).toContain('23 días restantes');
    });

    it('trial about to end: days left in the title and under it', () => {
      at('2026-12-22T18:00:00.000Z');
      // 21:00 on Dec 24 in Mexico City, already Dec 25 in UTC
      const text = renderedText(createTenant({ trialEndsAt: new Date('2026-12-25T03:00:00.000Z') }));

      expect(text).toContain('Trial terminando en 2 días');
      expect(text).toContain('2 días restantes');
    });

    it('trial about to end, seen in the evening: today is still the clinic day', () => {
      // 20:00 on Dec 22 in Mexico City, already Dec 23 in UTC
      at('2026-12-23T02:00:00.000Z');
      const text = renderedText(createTenant({ trialEndsAt: new Date('2026-12-25T15:00:00.000Z') }));

      expect(text).toContain('Trial terminando en 3 días');
    });

    it('expired trial: days since it ended', () => {
      at('2026-12-23T02:00:00.000Z');
      // 09:00 on Dec 20 in Mexico City
      const text = renderedText(createTenant({ trialEndsAt: new Date('2026-12-20T15:00:00.000Z') }));

      expect(text).toContain('Trial expirado hace 2 días');
      expect(text).toContain('Expirado hace 2 días');
    });

    it('canceled subscription: the day it ends', () => {
      at('2026-12-22T18:00:00.000Z');
      const text = renderedText(
        createTenant({
          subscriptionStatus: 'CANCELED',
          isTrialPeriod: false,
          // 20:00 on Dec 31 in Mexico City, already Jan 1 in UTC
          subscriptionEndsAt: new Date('2027-01-01T02:00:00.000Z'),
        })
      );

      expect(text).toContain('Tu suscripción termina el 31 diciembre 2026');
    });

    it('expired paid subscription: the day it expired, in both places', () => {
      at('2026-12-22T18:00:00.000Z');
      const text = renderedText(
        createTenant({
          subscriptionStatus: 'ACTIVE',
          isTrialPeriod: false,
          stripeSubscriptionId: 'sub_123',
          // 21:00 on Nov 30 in Mexico City, already Dec 1 in UTC
          subscriptionEndsAt: new Date('2026-12-01T03:00:00.000Z'),
        })
      );

      expect(text).toContain('ha expirado el 30 noviembre 2026');
      expect(text).toContain('Expirada el 30 nov 2026');
    });
  });
}
