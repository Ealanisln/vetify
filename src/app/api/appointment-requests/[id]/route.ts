import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/auth';
import { resolveBookingRequest } from '@/lib/booking-requests';

const resolveSchema = z.object({
  action: z.enum(['attend', 'discard']),
});

/**
 * Staff resolve a request from the public booking page: attended (CONFIRMED)
 * or discarded (REJECTED). Only PENDING requests of the caller's clinic.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { tenant } = await requirePermission('appointments', 'write');
    const { id } = await context.params;
    const { action } = resolveSchema.parse(await request.json());

    const resolved = await resolveBookingRequest(tenant.id, id, action);
    if (!resolved) {
      return NextResponse.json(
        { success: false, error: 'La solicitud no existe o ya fue resuelta' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: 'Datos inválidos', details: error.errors },
        { status: 400 }
      );
    }

    if (error instanceof Error && error.message.includes('Access denied')) {
      return NextResponse.json(
        { success: false, error: 'No tienes permiso para gestionar solicitudes de cita' },
        { status: 403 }
      );
    }

    console.error('[APPOINTMENT_REQUESTS] Error resolving request:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
