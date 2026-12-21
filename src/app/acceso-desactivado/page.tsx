import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LogoutLink } from '@kinde-oss/kinde-auth-nextjs/components';
import { getAuthenticatedUser } from '@/lib/auth';

// Depends on the session, never prerendered
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Acceso desactivado | Vetify',
  robots: { index: false, follow: false },
};

/**
 * Where a deactivated or removed staff member lands instead of the
 * dashboard. It never redirects while access is denied, so it cannot loop
 * with /dashboard or /onboarding.
 */
export default async function AccessDisabledPage() {
  const user = await getAuthenticatedUser({ allowDeniedStaff: true }).catch(() => null);

  if (!user) {
    redirect('/api/auth/login');
  }

  const denied = user.clinicAccess?.denied;

  // Reactivated, invited again or never denied: back to the app
  if (!denied) {
    redirect('/dashboard');
  }

  const clinicName = user.tenant?.name;
  const clinic = clinicName ? <strong>{clinicName}</strong> : 'la clínica';

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-8 text-center shadow-sm">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
          Tu acceso está desactivado
        </h1>

        <p className="mt-4 text-gray-600 dark:text-gray-300">
          {denied === 'INACTIVE' ? (
            <>
              Tu cuenta en {clinic} fue desactivada. Si crees que es un error, pide al
              administrador de la clínica que la reactive.
            </>
          ) : (
            <>
              Ya no formas parte del equipo de {clinic}. Si crees que es un error, pide al
              administrador de la clínica que te invite de nuevo.
            </>
          )}
        </p>

        <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">
          Iniciaste sesión como{' '}
          <span className="font-medium text-gray-700 dark:text-gray-200">{user.email}</span>
        </p>

        <LogoutLink className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-[#75a99c] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#5b9788] focus:outline-none focus:ring-2 focus:ring-[#75a99c] focus:ring-offset-2 dark:focus:ring-offset-gray-800">
          Cerrar sesión
        </LogoutLink>
      </div>
    </main>
  );
}
