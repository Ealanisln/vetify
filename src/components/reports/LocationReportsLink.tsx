'use client';

import Link from 'next/link';
import { MapPinIcon } from '@heroicons/react/24/outline';
import { useLocation } from '@/components/providers/LocationProvider';

/**
 * Entry point to the per-location report from the main Reports page. Only
 * clinics with more than one location get it: with a single one the report
 * shows the same figures as this page.
 */
export default function LocationReportsLink() {
  const { availableLocations } = useLocation();

  if (!availableLocations || availableLocations.length < 2) {
    return null;
  }

  return (
    <Link
      href="/dashboard/reports/locations"
      className="inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
    >
      <MapPinIcon className="h-4 w-4" aria-hidden="true" />
      Reportes por Ubicación
    </Link>
  );
}
