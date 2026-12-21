/**
 * Email Service Type Definitions
 *
 * Comprehensive types for the Resend transactional email system
 */

export type EmailTemplate =
  | 'appointment-confirmation'
  | 'appointment-reminder'
  | 'appointment-cancellation'
  | 'appointment-rescheduled'
  | 'appointment-staff-notification'
  | 'low-stock-alert'
  | 'treatment-reminder'
  | 'new-user-registration'
  | 'new-subscription-payment'
  | 'payment-failed-alert'
  | 'testimonial-request'
  | 'staff-invitation'
  | 'trial-expiring'
  | 'trial-expired'
  | 'trial-welcome'
  | 'trial-activation-nudge'
  | 'trial-checkin'
  | 'data-retention-warning';

export type EmailStatus =
  | 'PENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'BOUNCED'
  | 'FAILED';

export interface EmailRecipient {
  email: string;
  name?: string;
}

export interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
}

/**
 * Base email data structure
 */
export interface BaseEmailData {
  to: EmailRecipient;
  subject: string;
  tenantId: string;
  from?: {
    email: string;
    name: string;
  };
  replyTo?: string;
  /**
   * IANA timezone used to format dates and times in the body (the clinic's,
   * from getClinicTimeZone). Defaults to DEFAULT_CLINIC_TIME_ZONE because the
   * server runs in UTC.
   */
  timeZone?: string;
  cc?: EmailRecipient[];
  bcc?: EmailRecipient[];
  attachments?: EmailAttachment[];
}

/**
 * Appointment Confirmation Email Data
 */
export interface AppointmentConfirmationData extends BaseEmailData {
  template: 'appointment-confirmation';
  data: {
    appointmentId: string;
    petName: string;
    ownerName: string;
    appointmentDate: Date;
    appointmentTime: string;
    serviceName: string;
    clinicName: string;
    clinicAddress?: string;
    clinicPhone?: string;
    veterinarianName?: string;
    notes?: string;
  };
}

/**
 * Appointment Reminder Email Data
 */
export interface AppointmentReminderData extends BaseEmailData {
  template: 'appointment-reminder';
  data: {
    appointmentId: string;
    petName: string;
    ownerName: string;
    appointmentDate: Date;
    appointmentTime: string;
    serviceName: string;
    clinicName: string;
    clinicAddress?: string;
    clinicPhone?: string;
    veterinarianName?: string;
    hoursUntilAppointment: number;
  };
}

/**
 * Low Stock Alert Email Data
 */
export interface LowStockAlertData extends BaseEmailData {
  template: 'low-stock-alert';
  data: {
    clinicName: string;
    items: Array<{
      productName: string;
      currentStock: number;
      minimumStock: number;
      unit: string;
      category?: string;
    }>;
    alertDate: Date;
    totalLowStockItems: number;
  };
}

/**
 * Treatment Reminder Email Data
 */
export interface TreatmentReminderData extends BaseEmailData {
  template: 'treatment-reminder';
  data: {
    reminderId: string;
    petName: string;
    ownerName: string;
    treatmentName: string;
    treatmentType: 'VACCINATION' | 'MEDICATION' | 'CHECKUP' | 'OTHER';
    dueDate: Date;
    clinicName: string;
    clinicPhone?: string;
    veterinarianName?: string;
    notes?: string;
    daysUntilDue: number;
  };
}

/**
 * New User Registration Alert Email Data
 */
export interface NewUserRegistrationData extends BaseEmailData {
  template: 'new-user-registration';
  data: {
    userName: string;
    userEmail: string;
    tenantName: string;
    tenantSlug: string;
    /** Link to this tenant in the super-admin panel */
    adminTenantUrl: string;
    registrationDate: Date;
    planType: 'TRIAL' | 'PAID';
    trialEndsAt?: Date;
  };
}

/**
 * New Subscription Payment Alert Email Data
 */
export interface NewSubscriptionPaymentData extends BaseEmailData {
  template: 'new-subscription-payment';
  data: {
    userName: string;
    userEmail: string;
    tenantName: string;
    tenantSlug: string;
    /** Link to this tenant in the super-admin panel */
    adminTenantUrl: string;
    planName: string;
    planAmount: number;
    currency: string;
    billingInterval: 'month' | 'year';
    paymentDate: Date;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
  };
}

/**
 * Payment Failed Alert Email Data
 */
export interface PaymentFailedAlertData extends BaseEmailData {
  template: 'payment-failed-alert';
  data: {
    tenantName: string;
    tenantSlug: string;
    /** Link to this tenant in the super-admin panel */
    adminTenantUrl: string;
    userName?: string;
    userEmail?: string;
    failureReason: string;
    invoiceId?: string;
    amountDue?: number;
    currency?: string;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
    failureDate: Date;
  };
}

/**
 * Appointment Cancellation Email Data
 */
export interface AppointmentCancellationData extends BaseEmailData {
  template: 'appointment-cancellation';
  data: {
    appointmentId: string;
    petName: string;
    ownerName: string;
    appointmentDate: Date;
    appointmentTime: string;
    serviceName: string;
    clinicName: string;
    clinicPhone?: string;
    cancelledBy: 'CLIENT' | 'CLINIC';
    cancellationReason?: string;
  };
}

/**
 * Appointment Rescheduled Email Data
 */
export interface AppointmentRescheduledData extends BaseEmailData {
  template: 'appointment-rescheduled';
  data: {
    appointmentId: string;
    petName: string;
    ownerName: string;
    previousDate: Date;
    previousTime: string;
    newDate: Date;
    newTime: string;
    serviceName: string;
    clinicName: string;
    clinicAddress?: string;
    clinicPhone?: string;
    veterinarianName?: string;
  };
}

/**
 * Appointment Staff Notification Email Data
 */
export interface AppointmentStaffNotificationData extends BaseEmailData {
  template: 'appointment-staff-notification';
  data: {
    variant?: 'assigned';
    appointmentId: string;
    staffName: string;
    petName: string;
    petSpecies: string;
    petBreed?: string;
    ownerName: string;
    ownerPhone?: string;
    appointmentDate: Date;
    appointmentTime: string;
    serviceName: string;
    clinicName: string;
    notes?: string;
  };
}

/**
 * Booking Request Notification Email Data
 *
 * A request sent from the public booking page, which nobody has confirmed
 * yet. It shares the staff notification template key (and its EmailTemplate
 * enum value in the database) and is told apart by data.variant.
 */
export interface BookingRequestNotificationData extends BaseEmailData {
  template: 'appointment-staff-notification';
  data: {
    variant: 'booking-request';
    requestId: string;
    /** Who is greeted: the owner or administrator receiving this copy */
    staffName: string;
    petName: string;
    ownerName: string;
    ownerPhone?: string;
    ownerEmail?: string;
    /** An instant on the requested clinic day; formatted with the email timeZone */
    requestedDate?: Date;
    /** Clinic wall-clock time, HH:mm */
    requestedTime?: string;
    serviceName?: string;
    clinicName: string;
    notes?: string;
    dashboardUrl: string;
  };
}

/**
 * Testimonial Request Email Data
 */
export interface TestimonialRequestData extends BaseEmailData {
  template: 'testimonial-request';
  data: {
    appointmentId: string;
    ownerName: string;
    petName: string;
    serviceName: string;
    appointmentDate: Date;
    clinicName: string;
    clinicSlug: string;
    baseUrl: string;
  };
}

/**
 * Staff Invitation Email Data
 */
export interface StaffInvitationData extends BaseEmailData {
  template: 'staff-invitation';
  data: {
    staffName: string;
    email?: string;
    clinicName: string;
    position: string;
    inviteUrl: string;
    expirationDays: number;
  };
}

/**
 * Trial Expiring Email Data
 */
export interface TrialExpiringData extends BaseEmailData {
  template: 'trial-expiring';
  data: {
    clinicName: string;
    ownerName: string;
    daysRemaining: number;
    trialEndsDate: Date;
    upgradeUrl: string;
  };
}

/**
 * Trial Expired Email Data
 */
export interface TrialExpiredData extends BaseEmailData {
  template: 'trial-expired';
  data: {
    clinicName: string;
    ownerName: string;
    expiredDate: Date;
    upgradeUrl: string;
  };
}

/**
 * Trial Welcome Email Data (day 0)
 */
export interface TrialWelcomeData extends BaseEmailData {
  template: 'trial-welcome';
  data: {
    clinicName: string;
    ownerName: string;
    trialEndsDate: Date;
    createPetUrl: string;
    dashboardUrl: string;
  };
}

/**
 * Trial Activation Nudge Email Data (day 2, tenant has no pets yet)
 */
export interface TrialActivationNudgeData extends BaseEmailData {
  template: 'trial-activation-nudge';
  data: {
    clinicName: string;
    ownerName: string;
    createPetUrl: string;
  };
}

/**
 * Trial Check-in Email Data (day 7)
 */
export interface TrialCheckinData extends BaseEmailData {
  template: 'trial-checkin';
  data: {
    clinicName: string;
    ownerName: string;
    dashboardUrl: string;
  };
}

/**
 * Data Retention Warning Email Data
 */
export interface DataRetentionWarningData extends BaseEmailData {
  template: 'data-retention-warning';
  data: {
    clinicName: string;
    ownerName: string;
    daysRemaining: number;
    deletionDate: Date;
    reactivateUrl: string;
  };
}

/**
 * Union type for all email data types
 */
export type EmailData =
  | AppointmentConfirmationData
  | AppointmentReminderData
  | AppointmentCancellationData
  | AppointmentRescheduledData
  | AppointmentStaffNotificationData
  | BookingRequestNotificationData
  | LowStockAlertData
  | TreatmentReminderData
  | NewUserRegistrationData
  | NewSubscriptionPaymentData
  | PaymentFailedAlertData
  | TestimonialRequestData
  | StaffInvitationData
  | TrialExpiringData
  | TrialExpiredData
  | TrialWelcomeData
  | TrialActivationNudgeData
  | TrialCheckinData
  | DataRetentionWarningData;

/**
 * Email send result
 */
export interface EmailSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
  statusCode?: number;
}

/**
 * Email log entry for database
 */
export interface EmailLogEntry {
  tenantId: string;
  recipientEmail: string;
  recipientName?: string;
  subject: string;
  template: EmailTemplate;
  status: EmailStatus;
  sentAt?: Date;
  deliveredAt?: Date;
  error?: string;
  resendId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Email service configuration
 */
export interface EmailServiceConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  replyToEmail?: string;
  enableLogging?: boolean;
  dryRun?: boolean;
}

/**
 * Template rendering context
 */
export interface TemplateContext {
  tenantId: string;
  locale?: string;
  timezone?: string;
  brandColor?: string;
  logoUrl?: string;
}
