"use client";

import { useEffect, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  HomeIcon,
  UserGroupIcon,
  CalendarIcon,
  CubeIcon,
  ChartBarIcon,
  CogIcon,
  XMarkIcon,
  CreditCardIcon,
  DocumentTextIcon,
  CurrencyDollarIcon,
  MapPinIcon,
  StarIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import { UserWithTenant, TenantWithPlan } from '@/types';
import { LocationSwitcher } from '@/components/locations/LocationSwitcher';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import { useStaffPermissions } from '@/hooks/useStaffPermissions';
import { DASHBOARD_NAVIGATION, type DashboardNavigationItem } from './navigation';

interface SidebarProps {
  user: UserWithTenant;
  tenant: TenantWithPlan;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

// Skeleton component for loading state
const NavigationSkeleton = () => (
  <ul role="list" className="-mx-2 space-y-1">
    {[1, 2, 3, 4, 5].map((i) => (
      <li key={i}>
        <div className="flex gap-x-3 rounded-md p-2 animate-pulse">
          <div className="h-6 w-6 shrink-0 rounded bg-gray-200 dark:bg-gray-700" />
          <div className="h-5 w-24 rounded bg-gray-200 dark:bg-gray-700" />
        </div>
      </li>
    ))}
  </ul>
);

type NavigationIcon = React.ComponentType<{ className?: string }>;

interface NavigationItem extends DashboardNavigationItem {
  icon: NavigationIcon;
}

const NAVIGATION_ICONS: Record<string, NavigationIcon> = {
  '/dashboard': HomeIcon,
  '/dashboard/customers': UserGroupIcon,
  '/dashboard/pets': UserGroupIcon,
  '/dashboard/locations': MapPinIcon,
  '/dashboard/sales': CreditCardIcon,
  '/dashboard/caja': CurrencyDollarIcon,
  '/dashboard/inventory': CubeIcon,
  '/dashboard/medical-history': DocumentTextIcon,
  '/dashboard/appointments': CalendarIcon,
  '/dashboard/testimonials': StarIcon,
  '/dashboard/reports': ChartBarIcon,
  '/dashboard/staff': UsersIcon,
  '/dashboard/settings': CogIcon,
};

// Names and order live in ./navigation (shared with the top bar title)
const navigation: NavigationItem[] = DASHBOARD_NAVIGATION.map((item) => ({
  ...item,
  icon: NAVIGATION_ICONS[item.href] ?? HomeIcon,
}));

export function Sidebar({ user, tenant, sidebarOpen, setSidebarOpen }: SidebarProps) {
  const pathname = usePathname();
  const { canAccess, isLoading: permissionsLoading } = useStaffPermissions();

  // Filter navigation based on staff permissions
  const filteredNavigation = useMemo(() => {
    // While loading permissions, return empty array to show skeleton
    if (permissionsLoading) return [];

    const filtered = navigation.filter((item) => canAccess(item.feature, 'read'));

    // Fallback: if no items are accessible (shouldn't happen for valid users),
    // show all navigation items to prevent empty sidebar
    if (filtered.length === 0) {
      console.warn('[Sidebar] No accessible navigation items - showing all items as fallback');
      return navigation;
    }

    return filtered;
  }, [canAccess, permissionsLoading]);

  // Manejar escape key para cerrar sidebar
  useEffect(() => {
    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
      }
    };

    if (sidebarOpen) {
      document.addEventListener('keydown', handleEscapeKey);
      // Prevenir scroll del body cuando el sidebar está abierto
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleEscapeKey);
      document.body.style.overflow = 'unset';
    };
  }, [sidebarOpen, setSidebarOpen]);

  return (
    <>
      {/* Mobile sidebar overlay */}
      <div className={`relative z-50 lg:hidden ${sidebarOpen ? 'fixed inset-0' : 'hidden'}`}>
        {/* Background overlay */}
        <div 
          className={`fixed inset-0 bg-gray-900/80 transition-opacity duration-300 ease-linear ${
            sidebarOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
        
        {/* Sidebar panel */}
        <div className="fixed inset-0 flex">
          <div className={`relative mr-16 flex w-full max-w-xs flex-1 transform transition-transform duration-300 ease-in-out ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}>
            {/* Close button */}
            <div className="absolute left-full top-0 flex w-16 justify-center pt-5">
              <button
                type="button"
                className="-m-2.5 p-2.5 text-white hover:text-gray-300 transition-colors"
                onClick={() => setSidebarOpen(false)}
                aria-label="Cerrar sidebar"
              >
                <XMarkIcon className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
            
            {/* Sidebar content */}
            <div className="flex grow flex-col gap-y-5 overflow-y-auto bg-white dark:bg-gray-900 px-6 pb-4 shadow-xl">
              {/* Logo */}
              <div className="flex h-16 shrink-0 items-center">
                <Image
                  src="/logo/capybara-green.png"
                  alt="Vetify"
                  width={120}
                  height={40}
                  className="h-8 w-auto"
                />
                <span className="ml-2 text-xl font-semibold text-[#45635C] dark:text-[#75a99c]">
                  Vetify
                </span>
              </div>

              {/* Location Switcher */}
              <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                <LocationSwitcher />
              </div>

              {/* Navigation */}
              <nav className="flex flex-1 flex-col" aria-label="Navegación principal">
                <ul role="list" className="flex flex-1 flex-col gap-y-7">
                  <li>
                    {permissionsLoading ? (
                      <NavigationSkeleton />
                    ) : (
                      <ul role="list" className="-mx-2 space-y-1">
                        {filteredNavigation.map((item) => {
                          const isActive = pathname === item.href;
                          return (
                            <li key={item.name}>
                              <Link
                                href={item.href}
                                onClick={() => setSidebarOpen(false)}
                                className={`group flex gap-x-3 rounded-md p-3 text-sm leading-6 font-semibold transition-all duration-200 ${
                                  isActive
                                    ? 'bg-[#75a99c] text-white shadow-sm'
                                    : 'text-gray-700 hover:text-[#5b9788] hover:bg-[#e5f1ee] hover:scale-[1.02] dark:text-gray-300 dark:hover:text-[#75a99c] dark:hover:bg-[#2a3630]/30'
                                }`}
                              >
                                <item.icon className={`h-6 w-6 shrink-0 transition-colors ${
                                  isActive ? 'text-white' : 'text-gray-400 group-hover:text-[#5b9788] dark:text-gray-500 dark:group-hover:text-[#75a99c]'
                                }`} />
                                <span className="flex items-center gap-2">
                                  {item.name}
                                  {item.isPro && item.proTooltip && (
                                    <Tooltip content={item.proTooltip} position="top">
                                      <Badge variant="pro" className="text-[10px] px-1.5 py-0 leading-tight">
                                        PRO
                                      </Badge>
                                    </Tooltip>
                                  )}
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>

                  {/* User info section */}
                  <li className="-mx-6 mt-auto">
                    <div className="flex items-center gap-x-4 px-6 py-3 text-sm font-semibold leading-6 text-gray-900 dark:text-gray-100 border-t border-[#d5e3df] dark:border-gray-800">
                      <div className="h-8 w-8 rounded-full bg-[#75a99c] flex items-center justify-center text-white font-bold">
                        {user.firstName?.[0] || user.name?.[0] || 'U'}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="truncate">{user.firstName || user.name}</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400 truncate">{tenant.name}</span>
                      </div>
                    </div>
                  </li>
                </ul>
              </nav>
            </div>
          </div>
        </div>
      </div>

      {/* Static sidebar for desktop */}
      <div className="hidden lg:fixed lg:inset-y-0 lg:z-50 lg:flex lg:w-64 lg:flex-col">
        <div className="flex grow flex-col gap-y-5 overflow-y-auto border-r border-[#d5e3df] dark:border-gray-800 bg-white dark:bg-gray-900 px-6">
          {/* Logo */}
          <div className="flex h-16 shrink-0 items-center">
            <Image
              src="/logo/capybara-green.png"
              alt="Vetify"
              width={120}
              height={40}
              className="h-8 w-auto"
            />
            <span className="ml-2 text-xl font-semibold text-[#45635C] dark:text-[#75a99c]">
              Vetify
            </span>
          </div>

          {/* Location Switcher */}
          <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
            <LocationSwitcher />
          </div>

          {/* Navigation */}
          <nav className="flex flex-1 flex-col" aria-label="Navegación principal">
            <ul role="list" className="flex flex-1 flex-col gap-y-7">
              <li>
                {permissionsLoading ? (
                  <NavigationSkeleton />
                ) : (
                  <ul role="list" className="-mx-2 space-y-1">
                    {filteredNavigation.map((item) => {
                      const isActive = pathname === item.href;
                      return (
                        <li key={item.name}>
                          <Link
                            href={item.href}
                            className={`group flex gap-x-3 rounded-md p-2 text-sm leading-6 font-semibold transition-all duration-200 ${
                              isActive
                                ? 'bg-[#75a99c] text-white shadow-sm'
                                : 'text-gray-700 hover:text-[#5b9788] hover:bg-[#e5f1ee] hover:scale-[1.02] dark:text-gray-300 dark:hover:text-[#75a99c] dark:hover:bg-[#2a3630]/30'
                            }`}
                          >
                            <item.icon className={`h-6 w-6 shrink-0 transition-colors ${
                              isActive ? 'text-white' : 'text-gray-400 group-hover:text-[#5b9788] dark:text-gray-500 dark:group-hover:text-[#75a99c]'
                            }`} />
                            <span className="flex items-center gap-2">
                              {item.name}
                              {item.isPro && item.proTooltip && (
                                <Tooltip content={item.proTooltip} position="top">
                                  <Badge variant="pro" className="text-[10px] px-1.5 py-0 leading-tight">
                                    PRO
                                  </Badge>
                                </Tooltip>
                              )}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>

              {/* User info section */}
              <li className="-mx-6 mt-auto">
                <div className="flex items-center gap-x-4 px-6 py-3 text-sm font-semibold leading-6 text-gray-900 dark:text-gray-100 border-t border-[#d5e3df] dark:border-gray-800">
                  <div className="h-8 w-8 rounded-full bg-[#75a99c] flex items-center justify-center text-white font-bold">
                    {user.firstName?.[0] || user.name?.[0] || 'U'}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="truncate">{user.firstName || user.name}</span>
                    <span className="text-xs text-gray-500 dark:text-gray-400 truncate">{tenant.name}</span>
                  </div>
                </div>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </>
  );
} 