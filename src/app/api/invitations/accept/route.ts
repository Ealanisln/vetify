/**
 * POST /api/invitations/accept
 *
 * Accept an invitation and link the authenticated user to the staff record.
 * Requires authentication.
 *
 * Note: This endpoint handles the race condition where autoAcceptPendingInvitation
 * (in findOrCreateUser) may have already accepted the invitation during the
 * getAuthenticatedUser() call. In that case, we check if the user is already
 * linked and return success instead of an error.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/auth';
import { acceptInvitation, validateInvitation } from '@/lib/invitations/invitation-token';
import { prisma } from '@/lib/prisma';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  token: z.string().min(1, 'Token requerido'),
});

export async function POST(request: NextRequest) {
  try {
    // Get authenticated user
    // NOTE: This call may trigger autoAcceptPendingInvitation which could
    // accept the invitation before we get to the manual acceptance below
    // Accept the exact invitation from the link: skip the login-time
    // auto-accept, which matches by email and could pick another clinic.
    // A person removed from the clinic and invited again is denied
    // everywhere else: here they must get through to accept. Whether the
    // link is allowed is decided by acceptInvitation.
    const user = await getAuthenticatedUser({
      autoAcceptInvitations: false,
      allowDeniedStaff: true,
    });

    if (!user?.id) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para aceptar la invitación' },
        { status: 401 }
      );
    }

    // Parse body
    const body = await request.json();
    const { token } = bodySchema.parse(body);

    // First validate the token
    const validation = await validateInvitation(token);

    // Handle already-accepted invitation
    // This can happen due to race condition with autoAcceptPendingInvitation
    if (!validation.valid && validation.reason === 'Esta invitación ya fue aceptada') {
      // Check if the current user is already linked to a tenant
      // If so, the invitation was successfully processed (just by autoAccept instead of manually)
      if (user.tenantId && !user.clinicAccess?.denied) {
        // Get the tenant name for the success message
        const tenant = await prisma.tenant.findUnique({
          where: { id: user.tenantId },
          select: { name: true },
        });

        return NextResponse.json({
          success: true,
          message: '¡Invitación aceptada! Ahora tienes acceso al sistema.',
          tenantName: tenant?.name || 'la clínica',
          alreadyAccepted: true, // Flag to indicate this was auto-accepted
        });
      }

      // User is not linked, so this is a genuine error
      return NextResponse.json(
        { success: false, error: validation.reason },
        { status: 400 }
      );
    }

    if (!validation.valid) {
      return NextResponse.json(
        { success: false, error: validation.reason },
        { status: 400 }
      );
    }

    // Verify email matches
    const { invitation } = validation;
    if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_MISMATCH',
          invitationEmail: invitation.email,
          error: `Esta invitación es para ${invitation.email}. Debes iniciar sesión con ese email.`,
        },
        { status: 403 }
      );
    }

    // Accept the invitation
    const result = await acceptInvitation(token, user.id);

    // `in` check: boolean-discriminant narrowing needs strictNullChecks,
    // which this repo has off.
    if ('error' in result) {
      // Conflicts with an existing account link are 409 so the page can
      // offer to switch accounts instead of retrying.
      return NextResponse.json(
        { success: false, error: result.error, code: result.code },
        { status: result.code ? 409 : 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: '¡Invitación aceptada! Ahora tienes acceso al sistema.',
      staffId: result.staffId,
      tenantName: invitation.tenant.name,
    });
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('[API /invitations/accept] Error:', error);

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Datos inválidos', details: error.errors },
        { status: 400 }
      );
    }

    if (error instanceof Error && error.message === 'No authenticated user') {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para aceptar la invitación' },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: 'Error al aceptar la invitación' },
      { status: 500 }
    );
  }
}
