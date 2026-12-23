/**
 * @jest-environment jsdom
 *
 * Refs #327: the public navbar asked for /api/user on every visit. Without a
 * session the answer is a 401, which the browser logs as a console error.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';

jest.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: jest.fn() }),
}));

jest.mock('@/hooks/useThemeAware', () => ({
  useThemeAware: () => ({
    mounted: true,
    theme: 'light',
    rawTheme: 'light',
    setTheme: jest.fn(),
    isLight: true,
    isDark: false,
  }),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    const { priority: _priority, ...imgProps } = props;
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...imgProps} />;
  },
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    prefetch?: boolean | null;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

jest.mock('@kinde-oss/kinde-auth-nextjs/components', () => ({
  LogoutLink: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <button className={className}>{children}</button>
  ),
}));

import Nav from '@/components/navbar/Nav';

const jsonResponse = (body: unknown, status = 200) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body } as Response);

describe('Nav - session requests', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/user') return jsonResponse({ id: 'u1', email: 'ana@example.com', given_name: 'Ana' });
      if (url === '/api/user/tenant') return jsonResponse({ tenant: { id: 't1', name: 'Clínica Ana', slug: 'ana' } });
      if (url === '/api/staff/me') return jsonResponse({ position: 'MANAGER' });
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('does not request the user when the visitor has no session', async () => {
    render(<Nav hasSession={false} />);

    await waitFor(() => {
      expect(screen.getAllByText('Iniciar sesión').length).toBeGreaterThan(0);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still requests the user, the clinic and the staff record with a session', async () => {
    render(<Nav hasSession />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/staff/me', expect.anything());
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/user', expect.anything());
    expect(fetchMock).toHaveBeenCalledWith('/api/user/tenant', expect.anything());
    expect(screen.queryByText('Iniciar sesión')).not.toBeInTheDocument();
  });

  it('requests the user by default, as before', async () => {
    render(<Nav />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/user', expect.anything());
    });
  });
});
