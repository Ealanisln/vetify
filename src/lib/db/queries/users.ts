import { prisma } from '../../prisma';
import { serializeUser } from '../../serializers';
import { UserWithTenant } from "@/types";
import { getPendingInvitationByEmail, acceptInvitation } from '@/lib/invitations/invitation-token';
import type { ClinicAccess, ClinicStaff } from '@/lib/staff-access';

/**
 * Tenant, plan and the user's own Staff row in that tenant, in one query.
 * The staff row rides along so access to the clinic is decided without a
 * second query on every request.
 */
function clinicUserInclude(userId: string) {
  return {
    tenant: {
      include: {
        tenantSubscription: {
          include: { plan: true }
        },
        staff: {
          where: { userId },
          select: {
            id: true,
            name: true,
            position: true,
            email: true,
            isActive: true,
            tenantId: true,
          },
          take: 1,
        },
      }
    }
  };
}

/**
 * The clinic owner is its first user: the one who created it at onboarding.
 */
export async function getTenantOwnerId(tenantId: string): Promise<string | null> {
  const firstUser = await prisma.user.findFirst({
    where: { tenantId },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });

  return firstUser?.id ?? null;
}

type ClinicUserRow = {
  id: string;
  tenant: ({ id: string; staff?: ClinicStaff[] } & Record<string, unknown>) | null;
} & Record<string, unknown>;

/**
 * Decide whether the user may use the clinic they are linked to and move the
 * staff row out of the tenant object (the tenant is passed to client
 * components as is).
 *
 * - Active staff row: access, no extra query.
 * - Inactive or missing staff row: access only for the clinic owner. This is
 *   the one case that costs an extra query.
 */
async function withClinicAccess<T extends ClinicUserRow>(
  user: T
): Promise<T & { clinicAccess: ClinicAccess }> {
  if (!user.tenant) {
    return { ...user, clinicAccess: { staff: null, isOwner: null, denied: null } };
  }

  const { staff: staffRows, ...tenant } = user.tenant;
  const staff = staffRows?.[0] ?? null;
  const withoutStaff = { ...user, tenant };

  if (staff?.isActive) {
    return { ...withoutStaff, clinicAccess: { staff, isOwner: null, denied: null } };
  }

  const isOwner = (await getTenantOwnerId(user.tenant.id)) === user.id;
  const denied = isOwner ? null : staff ? 'INACTIVE' : 'REMOVED';

  return { ...withoutStaff, clinicAccess: { staff, isOwner, denied } };
}

/**
 * Auto-accept a pending invitation for a user.
 * Only runs when the email has exactly one pending invitation, and goes
 * through acceptInvitation so it applies the same safety checks as the
 * explicit invite-page flow.
 *
 * @param userId - The user ID to link
 * @param email - The user's email to find matching invitations
 * @returns Updated user with tenant or null if nothing was accepted
 */
async function autoAcceptPendingInvitation(userId: string, email: string) {
  try {
    const invitation = await getPendingInvitationByEmail(email);

    if (!invitation || !invitation.staff) {
      return null;
    }

    const result = await acceptInvitation(invitation.token, userId);
    if (!result.success) {
      return null;
    }

    return prisma.user.findUnique({
      where: { id: userId },
      include: clinicUserInclude(userId)
    });
  } catch (error) {
    console.error('[AutoAccept] Error auto-accepting invitation:', error);
    return null;
  }
}

export interface FindOrCreateUserOptions {
  /**
   * Auto-accept the user's single pending invitation (default true).
   * Pass false when the caller accepts a specific invitation token itself.
   */
  autoAcceptInvitations?: boolean;
}

export interface CreateOrUpdateUserData {
  id: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  name?: string;
}

/**
 * Check if user data has changed and needs updating
 * PERFORMANCE OPTIMIZATION: Only trigger updates when data actually changed
 * @exported for unit testing
 */
export function userDataNeedsUpdate(
  existingUser: { email: string; firstName: string | null; lastName: string | null; name: string | null; isActive: boolean },
  newData: { email: string; firstName?: string | null; lastName?: string | null; name?: string }
): boolean {
  const computedName = newData.name || `${newData.firstName || ''} ${newData.lastName || ''}`.trim() || newData.email.split('@')[0];

  return (
    existingUser.email !== newData.email ||
    existingUser.firstName !== (newData.firstName ?? null) ||
    existingUser.lastName !== (newData.lastName ?? null) ||
    existingUser.name !== computedName ||
    !existingUser.isActive
  );
}

/**
 * Find or create a user based on Kinde authentication data
 * Handles concurrent requests gracefully using upsert
 *
 * PERFORMANCE OPTIMIZED: Only updates user if data has actually changed
 *
 * @param data - User data from Kinde
 * @returns User with tenant information
 * @throws {Error} If Kinde data is invalid
 */
export async function findOrCreateUser(
  data: CreateOrUpdateUserData,
  options: FindOrCreateUserOptions = {}
): Promise<UserWithTenant> {
  const { id, email, firstName, lastName, name } = data;
  const autoAccept = options.autoAcceptInvitations !== false;

  // Validate required fields
  if (!id || !email) {
    throw new Error('User ID and email are required');
  }

  try {
    // Optimized: Fetch user WITH tenant in single query using include
    // This avoids separate RLS configuration and tenant query
    const existingUser = await prisma.user.findUnique({
      where: { id },
      include: clinicUserInclude(id)
    });

    // If user exists, only update if data has changed (PERFORMANCE: skip unnecessary writes)
    if (existingUser) {
      const needsUpdate = userDataNeedsUpdate(existingUser, { email, firstName, lastName, name });

      let userToReturn = existingUser;

      // Only perform UPDATE if data has actually changed
      if (needsUpdate) {
        userToReturn = await prisma.user.update({
          where: { id },
          data: {
            email,
            firstName,
            lastName,
            name: name || `${firstName || ''} ${lastName || ''}`.trim() || email.split('@')[0],
            isActive: true,
          },
          include: clinicUserInclude(id)
        });
      }

      const resolvedUser = await withClinicAccess(userToReturn);

      // A user without a clinic, or one removed from it who was invited
      // again, may have a pending invitation to accept
      if (autoAccept && (!userToReturn.tenantId || resolvedUser.clinicAccess.denied === 'REMOVED')) {
        const linkedUser = await autoAcceptPendingInvitation(id, email);
        if (linkedUser) {
          return serializeUser(await withClinicAccess(linkedUser));
        }
      }

      return serializeUser(resolvedUser);
    }

    // If user doesn't exist, try to create
    try {
      const newUser = await prisma.user.create({
        data: {
          id,
          email,
          firstName,
          lastName,
          name: name || `${firstName || ''} ${lastName || ''}`.trim() || email.split('@')[0],
          isActive: true,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          name: true,
          isActive: true,
          tenantId: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      // Check for pending invitations for new users
      const linkedUser = autoAccept ? await autoAcceptPendingInvitation(id, email) : null;
      if (linkedUser) {
        return serializeUser(await withClinicAccess(linkedUser));
      }

      // New users don't have tenant yet (will be set during onboarding)
      return serializeUser(await withClinicAccess({
        ...newUser,
        tenant: null,
      }));
    } catch (createError: unknown) {
      // Handle race condition: if create fails due to duplicate, fetch the existing user
      if (createError && typeof createError === 'object' && 'code' in createError && createError.code === 'P2002') {
        const user = await prisma.user.findUnique({
          where: { id },
          include: clinicUserInclude(id)
        });

        if (user) {
          return serializeUser(await withClinicAccess(user));
        }
      }
      throw createError;
    }
  } catch (error) {
    console.error('Error in findOrCreateUser:', error);
    throw new Error(`Failed to find or create user: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Find user by ID with tenant information
 *
 * @param userId - User ID to find
 * @returns User with tenant information or null if not found
 */
export async function findUserById(userId: string): Promise<UserWithTenant | null> {
  try {
    // Optimized: Fetch user WITH tenant in single query
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: clinicUserInclude(userId)
    });

    if (!user) {
      return null;
    }

    return serializeUser(await withClinicAccess(user));
  } catch (error) {
    console.error('Error finding user by ID:', error);
    throw new Error(`Failed to find user: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
} 