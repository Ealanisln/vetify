/**
 * #306: the top bar said "Dashboard" on Ubicaciones and Testimonios, and
 * "Personal" matched the screen but not the menu. Every sidebar section must
 * show its own name in the top bar.
 */
import { getPageTitle } from '@/components/dashboard/page-titles';
import { DASHBOARD_NAVIGATION } from '@/components/dashboard/navigation';

describe('getPageTitle', () => {
  it.each([
    ['/dashboard/locations', 'Ubicaciones'],
    ['/dashboard/locations/abc123', 'Ubicaciones'],
    ['/dashboard/testimonials', 'Testimonios'],
    ['/dashboard/staff', 'Personal'],
    ['/dashboard/staff/abc123', 'Personal'],
    ['/dashboard', 'Dashboard'],
    ['/dashboard/customers/new', 'Clientes'],
  ])('%s -> %s', (pathname, title) => {
    expect(getPageTitle(pathname)).toBe(title);
  });

  it('uses the same name as the sidebar for every section', () => {
    for (const item of DASHBOARD_NAVIGATION) {
      expect({ href: item.href, title: getPageTitle(item.href) }).toEqual({
        href: item.href,
        title: item.name,
      });
    }
  });

  it('calls the staff section "Personal" in the menu, like the screen does', () => {
    const staff = DASHBOARD_NAVIGATION.find((item) => item.href === '/dashboard/staff');

    expect(staff?.name).toBe('Personal');
  });
});
