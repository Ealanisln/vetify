import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { redirect } from "next/navigation";
import { serializeTenant, serializeUser } from "./serializers";
import {
  findOrCreateUser,
  findUserById,
  getTenantOwnerId,
  type FindOrCreateUserOptions,
} from "./db/queries/users";
import { UserWithTenant } from "@/types";
import { prisma } from "./prisma";
import type { StaffPositionType } from "./staff-positions";
import { SubscriptionRequiredError } from "./subscription/subscription-required-error";
import { hasSubscriptionAccess, type SubscriptionAccessTenant } from "./subscription/access";
import { getSubscriptionRequiredRedirect } from "./subscription/denial-reason";
import {
  STAFF_ACCESS_DENIED_CODE,
  STAFF_ACCESS_DENIED_MESSAGE,
  STAFF_ACCESS_DENIED_PATH,
  StaffAccessDeniedError,
  type ClinicAccess,
  type StaffAccessDeniedReason,
} from "./staff-access";

export { SubscriptionRequiredError, StaffAccessDeniedError };

export interface GetAuthenticatedUserOptions extends FindOrCreateUserOptions {
  /**
   * Return the user even when their access to the clinic is disabled.
   * Only for the page that explains it; everything else must deny.
   */
  allowDeniedStaff?: boolean;
}

/**
 * Deny a user whose staff access to their clinic is disabled.
 *
 * The same helpers serve pages and route handlers, so the error has to work
 * for both: it is the redirect error of next/navigation (pages land on the
 * explanation page) tagged with a code and an "Access denied" message (route
 * handlers answer 403, see staffAccessDeniedResponseFor).
 */
function denyStaffAccess(reason: StaffAccessDeniedReason): never {
  try {
    redirect(STAFF_ACCESS_DENIED_PATH);
  } catch (redirectError) {
    if (redirectError && typeof redirectError === 'object') {
      throw Object.assign(redirectError, {
        message: STAFF_ACCESS_DENIED_MESSAGE,
        code: STAFF_ACCESS_DENIED_CODE,
        reason,
      });
    }
  }

  throw new StaffAccessDeniedError(reason);
}

/**
 * The single place that resolves the signed-in user and their clinic.
 * Denies deactivated or removed staff unless allowDeniedStaff is set.
 */
export async function getAuthenticatedUser(
  options: GetAuthenticatedUserOptions = {}
): Promise<UserWithTenant> {
  const { allowDeniedStaff, ...findOptions } = options;
  const { getUser } = getKindeServerSession();
  const kindeUser = await getUser();
  
  if (!kindeUser) {
    throw new Error('No authenticated user');
  }

  // Use centralized findOrCreateUser function to handle concurrent requests
  const user = await findOrCreateUser({
    id: kindeUser.id,
    email: kindeUser.email || '',
    firstName: kindeUser.given_name,
    lastName: kindeUser.family_name,
    name: `${kindeUser.given_name || ''} ${kindeUser.family_name || ''}`.trim(),
  }, findOptions);

  if (user.clinicAccess?.denied && !allowDeniedStaff) {
    denyStaffAccess(user.clinicAccess.denied);
  }

  return user;
}

/**
 * Tenant of a user for callers that read the Kinde session themselves.
 * Returns null when the user's staff access to the clinic is disabled.
 */
export async function getTenantForUser(userId: string) {
  const user = await findUserById(userId);

  if (user?.clinicAccess?.denied) {
    return null;
  }
  
  // Serialize the tenant data to convert Decimal fields to numbers
  return serializeTenant(user?.tenant);
}

/**
 * Check if user needs to complete onboarding (i.e., doesn't have a tenant)
 */
export async function checkUserNeedsOnboarding() {
  const user = await getAuthenticatedUser();
  return !user?.tenant;
}

/**
 * Check if user is a super admin (Vetify employee)
 * @deprecated Use isSuperAdmin from super-admin.ts instead
 */
export function isAdmin(email: string): boolean {
  return email.endsWith('@vetify.pro') || email.endsWith('@vetify.com') || email.endsWith('@alanis.dev');
}

/**
 * Require super admin access
 * @deprecated Use requireSuperAdmin from super-admin.ts instead
 */
export async function requireAdmin() {
  const user = await getAuthenticatedUser();
  
  if (!isAdmin(user.email)) {
    throw new Error('Access denied. Admin privileges required.');
  }
  
  return { user };
}

/**
 * Require authentication and tenant. If user doesn't have a tenant, redirect to onboarding.
 * Returns user and tenant with all Decimal fields serialized to numbers.
 */
export async function requireAuth() {
  const { user, tenant } = await requireAuthWithAccess();
  return { user, tenant };
}

/**
 * requireAuth() plus the clinic access resolved with the user. The access
 * details stay on the server: they are not part of the user object that
 * pages hand to client components.
 */
async function requireAuthWithAccess() {
  const { clinicAccess, ...user } = await getAuthenticatedUser();

  if (!user?.tenant) {
    // Redirect to onboarding if user doesn't have a tenant
    redirect('/onboarding');
  }

  // Explicitly serialize both user and tenant to ensure Decimal fields are converted to plain numbers
  // and all functions/methods are removed. This is critical because Next.js cannot pass Decimal objects
  // or functions from server to client components
  // Use JSON round-trip to force complete serialization and remove any Prisma-specific types
  const serializedTenant = serializeTenant(user.tenant);
  const serializedUser = serializeUser(user);

  // Final JSON round-trip to ensure absolutely no functions remain
  const tenant = JSON.parse(JSON.stringify(serializedTenant));
  const cleanUser = JSON.parse(JSON.stringify(serializedUser));

  return { user: cleanUser, tenant, clinicAccess: clinicAccess as ClinicAccess | undefined };
}

/**
 * Get authenticated user and tenant, but allow users without tenants (for onboarding flow)
 * Returns tenant with all Decimal fields serialized to numbers if present.
 */
export async function getAuthenticatedUserWithOptionalTenant() {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { clinicAccess, ...user } = await getAuthenticatedUser();

  // Serialize both user and tenant if present
  const serializedUser = serializeUser(user);
  const serializedTenant = user?.tenant ? serializeTenant(user.tenant) : null;

  // Final JSON round-trip to ensure absolutely no functions remain
  const cleanUser = JSON.parse(JSON.stringify(serializedUser));
  const cleanTenant = serializedTenant ? JSON.parse(JSON.stringify(serializedTenant)) : null;

  return { user: cleanUser, tenant: cleanTenant };
}

/**
 * Check if tenant has an active subscription, a valid trial period, or is
 * inside the 7-day grace period after a failed payment (PAST_DUE).
 * The rule lives in subscription/access.ts so every guard shares it.
 * @returns true if tenant can access premium features, false otherwise
 */
export function hasActiveSubscription(tenant: SubscriptionAccessTenant): boolean {
  return hasSubscriptionAccess(tenant);
}

/**
 * Require active subscription (paid or valid trial).
 * If subscription is not active or trial expired, redirect to pricing page.
 *
 * Use this in pages/API routes that require active subscription.
 *
 * @example
 * ```typescript
 * export default async function PetsPage() {
 *   const { user, tenant } = await requireActiveSubscription();
 *   // ... rest of page logic
 * }
 * ```
 */
export async function requireActiveSubscription() {
  const { user, tenant } = await requireAuth();

  if (!hasActiveSubscription(tenant)) {
    redirect(getSubscriptionRequiredRedirect(tenant));
  }

  return { user, tenant };
}

/**
 * Route-handler variant of requireActiveSubscription().
 *
 * redirect() only works from server components and server actions: inside a
 * route handler the NEXT_REDIRECT throw lands in the handler's try/catch and
 * surfaces as a generic 500. Route handlers must use this variant and map
 * SubscriptionRequiredError to subscriptionRequiredResponse() (403).
 */
export async function requireActiveSubscriptionApi() {
  const { user, tenant } = await requireAuth();

  if (!hasActiveSubscription(tenant)) {
    throw new SubscriptionRequiredError();
  }

  return { user, tenant };
}

// =============================================================================
// STAFF FUNCTIONS
// =============================================================================

export interface StaffInfo {
  id: string;
  name: string;
  position: StaffPositionType;
  email: string | null;
  isActive: boolean;
  tenantId: string;
}

/**
 * Get staff record for the authenticated user
 * Returns null if user has no associated staff record
 */
export async function getStaffForUser(userId: string): Promise<StaffInfo | null> {
  const staff = await prisma.staff.findUnique({
    where: { userId },
    select: {
      id: true,
      name: true,
      position: true,
      email: true,
      isActive: true,
      tenantId: true,
    },
  });

  if (!staff) return null;

  return {
    ...staff,
    position: staff.position as StaffPositionType,
  };
}

/**
 * Get staff record for authenticated user with auth check
 * Returns user, tenant, and staff info
 */
export async function requireAuthWithStaff() {
  const { user, tenant, staff } = await requireAuthWithStaffAccess();
  return { user, tenant, staff };
}

async function requireAuthWithStaffAccess() {
  const { user, tenant, clinicAccess } = await requireAuthWithAccess();

  // The staff row normally comes with the user query; only a user object
  // without access details needs the lookup
  const staff: StaffInfo | null = clinicAccess
    ? clinicAccess.staff && {
        ...clinicAccess.staff,
        position: clinicAccess.staff.position as StaffPositionType,
      }
    : await getStaffForUser(user.id);

  return { user, tenant, staff, isOwner: clinicAccess?.isOwner ?? null };
}

/**
 * Check if a user is the owner of a tenant (first user to join)
 */
async function isTenantOwner(userId: string, tenantId: string): Promise<boolean> {
  return (await getTenantOwnerId(tenantId)) === userId;
}

/**
 * Require authentication and a specific permission level
 * Throws if user doesn't have the required permission
 */
export async function requirePermission(
  feature: string,
  action: 'read' | 'write' | 'delete' = 'read'
) {
  const { user, tenant, staff, isOwner: knownOwner } = await requireAuthWithStaffAccess();

  // Import dynamically to avoid circular dependency
  const { canAccess } = await import('./staff-permissions');

  // No staff record: only the real tenant owner gets admin access. A user
  // removed from the clinic has no staff record either.
  if (!staff) {
    const isOwner = knownOwner ?? (await isTenantOwner(user.id, tenant.id));
    if (!isOwner) {
      throw new Error(`Access denied. You don't have permission to ${action} ${feature}.`);
    }
    return { user, tenant, staff: null, position: 'MANAGER' as StaffPositionType };
  }

  // Check if staff has permission for this feature
  if (canAccess(staff.position, feature as import('./staff-permissions').Feature, action)) {
    return { user, tenant, staff, position: staff.position };
  }

  // Staff doesn't have permission by role - check if they're the tenant owner
  // Tenant owners always get MANAGER-level access regardless of their staff position
  const isOwner = knownOwner ?? (await isTenantOwner(user.id, tenant.id));
  if (isOwner) {
    return { user, tenant, staff, position: 'MANAGER' as StaffPositionType };
  }

  // Not owner and doesn't have permission
  throw new Error(`Access denied. You don't have permission to ${action} ${feature}.`);
} 