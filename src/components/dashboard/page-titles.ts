import { DASHBOARD_NAVIGATION } from './navigation';

const HOME = '/dashboard';
const FALLBACK_TITLE = 'Dashboard';

/**
 * Title shown in the top bar: the name of the sidebar section the route
 * belongs to (nested routes included).
 */
export function getPageTitle(pathname: string): string {
  const section = DASHBOARD_NAVIGATION.find(
    (item) =>
      item.href !== HOME && (pathname === item.href || pathname.startsWith(`${item.href}/`))
  );

  return section?.name ?? FALLBACK_TITLE;
}
