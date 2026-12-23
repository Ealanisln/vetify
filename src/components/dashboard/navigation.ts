import type { Feature } from '@/lib/staff-permissions';

export interface DashboardNavigationItem {
  name: string;
  href: string;
  feature: Feature;
  isPro?: boolean;
  proTooltip?: string;
}

/**
 * Sections of the dashboard, in sidebar order. Single source for the name of
 * each section: the sidebar renders it and the top bar title is derived from
 * it (page-titles.ts), so the two cannot disagree.
 *
 * NOTE: All features are accessible to basic plans with some limitations:
 * - Inventario: Basic inventory for all, advanced features require Plan Profesional
 * - Reportes: Basic reports for all, advanced analytics require Plan Profesional
 * - Caja: Basic single cash drawer for all, multiple drawers require Plan Profesional
 */
export const DASHBOARD_NAVIGATION: DashboardNavigationItem[] = [
  { name: 'Dashboard', href: '/dashboard', feature: 'dashboard' },
  { name: 'Clientes', href: '/dashboard/customers', feature: 'customers' },
  { name: 'Mascotas', href: '/dashboard/pets', feature: 'pets' },
  { name: 'Ubicaciones', href: '/dashboard/locations', feature: 'locations' },
  { name: 'Punto de Venta', href: '/dashboard/sales', feature: 'sales' },
  { name: 'Caja', href: '/dashboard/caja', feature: 'sales', isPro: true, proTooltip: 'Una caja por sucursal en Plan Profesional' },
  { name: 'Inventario', href: '/dashboard/inventory', feature: 'inventory', isPro: true, proTooltip: 'Análisis avanzado en Plan Profesional' },
  { name: 'Historia Clínica', href: '/dashboard/medical-history', feature: 'medical' },
  { name: 'Citas', href: '/dashboard/appointments', feature: 'appointments' },
  { name: 'Testimonios', href: '/dashboard/testimonials', feature: 'testimonials' },
  { name: 'Reportes', href: '/dashboard/reports', feature: 'reports', isPro: true, proTooltip: 'Analytics avanzados en Plan Profesional' },
  // "Personal", like the screen, its dialogs and the reports; it used to say "Equipo" here only
  { name: 'Personal', href: '/dashboard/staff', feature: 'staff' },
  { name: 'Configuración', href: '/dashboard/settings', feature: 'settings' },
];
