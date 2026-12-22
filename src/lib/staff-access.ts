import { NextResponse } from 'next/server';

/**
 * Access of a signed-in user to the clinic their account is linked to.
 *
 * Kept free of Prisma and Kinde so route handlers and their tests can import
 * the error and the 403 answer while mocking lib/auth wholesale.
 */

export const STAFF_ACCESS_DENIED_CODE = 'STAFF_ACCESS_DENIED' as const;

/** Page that explains the situation and offers to sign out. */
export const STAFF_ACCESS_DENIED_PATH = '/acceso-desactivado';

/**
 * INACTIVE: the user's Staff row in the clinic is deactivated.
 * REMOVED: the user is still linked to the clinic but has no Staff row and
 * is not its owner.
 */
export type StaffAccessDeniedReason = 'INACTIVE' | 'REMOVED';

/**
 * Starts with "Access denied" because route handlers already map that prefix
 * to a 403. Mentions NEXT_REDIRECT because the same error doubles as a page
 * redirect (see denyStaffAccess in lib/auth) and some callers recognize
 * redirects by message.
 */
export const STAFF_ACCESS_DENIED_MESSAGE =
  'Access denied. Staff access to this clinic is disabled (NEXT_REDIRECT to /acceso-desactivado).';

export interface ClinicStaff {
  id: string;
  name: string;
  position: string;
  email: string | null;
  isActive: boolean;
  tenantId: string;
}

export interface ClinicAccess {
  /** The user's Staff row in their clinic, if any. */
  staff: ClinicStaff | null;
  /** null when ownership was not needed to decide (active staff, no clinic). */
  isOwner: boolean | null;
  denied: StaffAccessDeniedReason | null;
}

export class StaffAccessDeniedError extends Error {
  readonly code = STAFF_ACCESS_DENIED_CODE;
  readonly reason: StaffAccessDeniedReason;

  constructor(reason: StaffAccessDeniedReason) {
    super(STAFF_ACCESS_DENIED_MESSAGE);
    this.name = 'StaffAccessDeniedError';
    this.reason = reason;
  }
}

/**
 * Checks the code instead of the class: the error thrown from a page is a
 * Next.js redirect error tagged with this code, not a StaffAccessDeniedError.
 */
export function isStaffAccessDeniedError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code: unknown }).code === STAFF_ACCESS_DENIED_CODE
  );
}

/** The JSON answer of every route handler for a user without clinic access. */
export function staffAccessDeniedResponse() {
  return NextResponse.json(
    {
      error: 'Tu acceso a esta clínica está desactivado',
      message: 'Tu acceso a esta clínica está desactivado',
      code: STAFF_ACCESS_DENIED_CODE,
    },
    { status: 403 }
  );
}

/**
 * For catch blocks: the 403 answer when the error is a denied staff access,
 * null otherwise.
 */
export function staffAccessDeniedResponseFor(error: unknown) {
  return isStaffAccessDeniedError(error) ? staffAccessDeniedResponse() : null;
}
