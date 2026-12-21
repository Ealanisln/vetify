/**
 * The page a deactivated or removed staff member lands on: a clear message,
 * a way to sign out, and no redirect back into the dashboard while denied.
 */
import { render, screen } from '@testing-library/react';

const mockGetAuthenticatedUser = jest.fn();
jest.mock('@/lib/auth', () => ({
  getAuthenticatedUser: (...args: unknown[]) => mockGetAuthenticatedUser(...args),
}));

const mockRedirect = jest.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}));

// Kinde's LogoutLink renders a plain anchor to its logout endpoint
const KINDE_LOGOUT_HREF = '/api/auth/logout';
jest.mock('@kinde-oss/kinde-auth-nextjs/components', () => ({
  LogoutLink: ({ children, ...props }: { children: React.ReactNode }) => (
    <a href={KINDE_LOGOUT_HREF} {...props}>
      {children}
    </a>
  ),
}));

import AccessDisabledPage from '@/app/acceso-desactivado/page';

const user = (denied: 'INACTIVE' | 'REMOVED' | null, tenant: unknown = { id: 't1', name: 'Clínica Norte' }) => ({
  id: 'user-1',
  email: 'ana@example.com',
  tenant,
  clinicAccess: { staff: null, isOwner: false, denied },
});

describe('/acceso-desactivado', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reads the user without triggering the denial it explains', async () => {
    mockGetAuthenticatedUser.mockResolvedValue(user('INACTIVE'));

    render(await AccessDisabledPage());

    expect(mockGetAuthenticatedUser).toHaveBeenCalledWith(
      expect.objectContaining({ allowDeniedStaff: true })
    );
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('tells a deactivated staff member what happened and lets them sign out', async () => {
    mockGetAuthenticatedUser.mockResolvedValue(user('INACTIVE'));

    render(await AccessDisabledPage());

    expect(screen.getByRole('heading', { name: 'Tu acceso está desactivado' })).toBeInTheDocument();
    expect(screen.getByText(/Clínica Norte/)).toBeInTheDocument();
    expect(screen.getByText(/reactive/)).toBeInTheDocument();
    expect(screen.getByText('ana@example.com')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cerrar sesión' })).toHaveAttribute(
      'href',
      '/api/auth/logout'
    );
  });

  it('tells a removed person to ask for a new invitation', async () => {
    mockGetAuthenticatedUser.mockResolvedValue(user('REMOVED'));

    render(await AccessDisabledPage());

    expect(screen.getByText(/te invite de nuevo/)).toBeInTheDocument();
  });

  it('sends a user with access back to the dashboard', async () => {
    mockGetAuthenticatedUser.mockResolvedValue(user(null));

    await expect(AccessDisabledPage()).rejects.toThrow('NEXT_REDIRECT:/dashboard');
  });

  it('sends a signed-out visitor to login', async () => {
    mockGetAuthenticatedUser.mockRejectedValue(new Error('No authenticated user'));

    await expect(AccessDisabledPage()).rejects.toThrow('NEXT_REDIRECT:/api/auth/login');
  });
});
