/**
 * @jest-environment jsdom
 *
 * Refs #327: /precios asked /api/auth/me on every visit; anonymous visitors
 * got a 401 logged in the console.
 * Refs #324: plans from a live Stripe catalog must show their feature list.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { COMPLETE_PLANS } from '@/lib/pricing-config';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

jest.mock('@/lib/analytics/meta-events', () => ({
  trackViewContent: jest.fn(),
}));

import { PricingPageEnhanced } from '@/components/pricing';

const jsonResponse = (body: unknown, status = 200) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body } as Response);

const livePlan = (id: string, planKey: string, name: string, amount: number) => ({
  id,
  planKey,
  name,
  description: name,
  features: [],
  prices: {
    monthly: { id: `price_${planKey}_m`, unitAmount: amount, currency: 'mxn', interval: 'month', intervalCount: 1 },
    yearly: { id: `price_${planKey}_y`, unitAmount: amount * 8, currency: 'mxn', interval: 'year', intervalCount: 1 },
  },
});

describe('PricingPageEnhanced', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          success: true,
          plans: [
            livePlan('prod_TOO1tpvYblty9Y', 'BASICO', 'Plan Básico', 59900),
            livePlan('prod_TOO1RsH4C7mQmr', 'PROFESIONAL', 'Plan Profesional', 119900),
          ],
        });
      }
      if (url === '/api/public/promotion') return jsonResponse({ active: false });
      if (url === '/api/auth/me') return jsonResponse({ authenticated: false }, 401);
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const calledUrls = () => fetchMock.mock.calls.map(([input]) => String(input));

  it('does not check the session when the visitor has none', async () => {
    render(<PricingPageEnhanced tenant={null} hasSession={false} />);

    await waitFor(() => expect(screen.queryByText('Cargando planes...')).not.toBeInTheDocument());

    expect(calledUrls()).toContain('/api/pricing');
    expect(calledUrls()).not.toContain('/api/auth/me');
    expect(calledUrls()).not.toContain('/api/subscription/current');
  });

  it('checks the session by default, as before', async () => {
    render(<PricingPageEnhanced tenant={null} />);

    await waitFor(() => expect(calledUrls()).toContain('/api/auth/me'));
  });

  it('lists the features of plans that come from the live catalog without any', async () => {
    render(<PricingPageEnhanced tenant={null} hasSession={false} />);

    await waitFor(() => expect(screen.queryByText('Cargando planes...')).not.toBeInTheDocument());

    for (const key of ['BASICO', 'PROFESIONAL'] as const) {
      const firstFeature = COMPLETE_PLANS[key].features[0].name;
      expect(screen.getAllByText(firstFeature).length).toBeGreaterThan(0);
    }
  });
});
