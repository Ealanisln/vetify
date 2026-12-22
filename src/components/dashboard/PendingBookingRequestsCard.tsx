'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { BookingRequestAction, BookingRequestItem } from '@/lib/booking-requests';

interface PendingBookingRequestsCardProps {
  /** Every PENDING request of the clinic; `requests` holds only the newest */
  count: number;
  requests: BookingRequestItem[];
  /** Whether this user may mark requests as attended or discard them */
  canManage: boolean;
}

const GENERIC_ERROR = 'No se pudo actualizar la solicitud. Intenta de nuevo.';

/** Digits and a leading + only: the phone was typed into a public form */
function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/**
 * Requests sent from the public booking page that nobody has answered yet.
 * Renders nothing when there are none.
 */
export function PendingBookingRequestsCard({
  count,
  requests,
  canManage,
}: PendingBookingRequestsCardProps) {
  const router = useRouter();
  const [resolvedIds, setResolvedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visible = requests.filter((request) => !resolvedIds.includes(request.id));
  const pending = Math.max(0, count - (requests.length - visible.length));
  const notListed = pending - visible.length;

  if (pending === 0) return null;

  async function resolve(request: BookingRequestItem, action: BookingRequestAction) {
    setBusyId(request.id);
    setError(null);
    try {
      const response = await fetch(`/api/appointment-requests/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(body?.error || GENERIC_ERROR);
        return;
      }
      setResolvedIds((ids) => [...ids, request.id]);
      // Brings in the next requests when more are waiting than the ones listed
      router.refresh();
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      aria-labelledby="pending-booking-requests-title"
      data-testid="pending-booking-requests"
      className="bg-white dark:bg-gray-800 shadow-card rounded-lg border border-amber-300 dark:border-amber-700"
    >
      <div className="px-4 py-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span
            data-testid="pending-booking-requests-count"
            className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-amber-100 px-2 text-sm font-semibold text-amber-800 dark:bg-amber-900 dark:text-amber-200"
          >
            {pending}
          </span>
          <h3
            id="pending-booking-requests-title"
            className="text-lg leading-6 font-medium text-gray-900 dark:text-gray-100"
          >
            Solicitudes de cita pendientes
          </h3>
        </div>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Llegaron desde tu página pública. No son citas confirmadas: contacta a la persona y agenda la cita.
        </p>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <ul role="list" className="mt-4 divide-y divide-gray-200 dark:divide-gray-700">
          {visible.map((request) => (
            <li
              key={request.id}
              data-testid={`booking-request-${request.id}`}
              className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 text-sm">
                <p className="font-medium text-gray-900 dark:text-gray-100 break-words">
                  {request.customerName}
                </p>
                <p className="text-gray-600 dark:text-gray-300 break-words">
                  {request.customerPhone && (
                    <a
                      href={telHref(request.customerPhone)}
                      className="font-medium text-[#5b9788] hover:text-[#75a99c] dark:text-[#75a99c] dark:hover:text-[#8cbcb0]"
                    >
                      {request.customerPhone}
                    </a>
                  )}
                  {request.customerPhone && request.customerEmail && ' · '}
                  {request.customerEmail && <span>{request.customerEmail}</span>}
                  {!request.customerPhone && !request.customerEmail && 'Sin datos de contacto'}
                </p>
                <p className="mt-1 text-gray-600 dark:text-gray-300 break-words">
                  🐾 {request.petName}
                  {request.service ? ` · ${request.service}` : ''}
                </p>
                <p className="text-gray-600 dark:text-gray-300">
                  📅 {request.requestedFor ?? 'Sin fecha preferida'}
                </p>
                {request.notes && (
                  <p className="mt-1 text-gray-500 dark:text-gray-400 break-words">
                    📝 {request.notes}
                  </p>
                )}
                {request.reviewNotes && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300 break-words">
                    {request.reviewNotes}
                  </p>
                )}
                <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
                  Recibida: {request.receivedAt}
                </p>
              </div>

              {canManage && (
                <div className="flex flex-shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => resolve(request, 'attend')}
                    aria-label={`Marcar como atendida la solicitud de ${request.customerName}`}
                    className="inline-flex items-center rounded-md border border-transparent bg-[#75a99c] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#5b9788] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Atendida
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => resolve(request, 'discard')}
                    aria-label={`Descartar la solicitud de ${request.customerName}`}
                    className="inline-flex items-center rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                  >
                    Descartar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>

        {notListed > 0 && (
          <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">y {notListed} más</p>
        )}
      </div>
    </section>
  );
}
