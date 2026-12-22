/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';

const linkProps: Record<string, { prefetch?: boolean | null }> = {};

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, prefetch, ...props }: { children: React.ReactNode; href: string; prefetch?: boolean | null }) => {
    linkProps[href] = { prefetch };
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  },
}));

import NotFound from '@/app/not-found';

// Refs #328: prefetching /dashboard for an anonymous visitor follows the
// login redirect to Kinde, which the CSP blocks and the console reports.
describe('404 page', () => {
  it('does not prefetch the dashboard link', () => {
    render(<NotFound />);

    expect(screen.getByRole('link', { name: /Ir al Dashboard/ })).toHaveAttribute('href', '/dashboard');
    expect(linkProps['/dashboard'].prefetch).toBe(false);
  });

  it('keeps the links back to the site', () => {
    render(<NotFound />);

    expect(screen.getByRole('link', { name: /Volver al Inicio/ })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: /Contáctanos/ })).toHaveAttribute('href', '/contacto');
  });
});
