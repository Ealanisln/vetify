/**
 * #307: the floating bug-report button sat on top of the form's main button
 * (seen on Nuevo Cliente). The page content must leave room for it at the
 * bottom, so scrolling to the end always clears the last row of buttons.
 */
import { render, screen } from '@testing-library/react';
import type { TenantWithPlan, UserWithTenant } from '@/types';

jest.mock('@/components/dashboard', () => ({
  Sidebar: () => <nav data-testid="sidebar" />,
  DashboardHeader: () => <header data-testid="header" />,
}));
jest.mock('@/components/providers/LocationProvider', () => ({
  LocationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/providers/CurrencyProvider', () => ({
  CurrencyProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/bug-report', () => ({
  BugReportButton: () => <button data-testid="bug-report-button" />,
}));

import { DashboardLayoutClient } from '@/app/dashboard/DashboardLayoutClient';

describe('DashboardLayoutClient', () => {
  it('reserves space under the content for the floating report button', () => {
    render(
      <DashboardLayoutClient
        user={{} as UserWithTenant}
        tenant={{} as TenantWithPlan}
        currencyCode="MXN"
      >
        <form>
          <button type="submit">Guardar</button>
        </form>
      </DashboardLayoutClient>
    );

    const main = screen.getByRole('main');
    expect(screen.getByTestId('bug-report-button')).toBeInTheDocument();
    // Button: bottom-6 (24px) + 48px tall = 72px. pb-24 (96px) clears it.
    expect(main.className).toContain('pb-24');
  });
});
