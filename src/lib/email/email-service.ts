/**
 * Resend Email Service
 *
 * Main service wrapper for sending transactional emails using Resend.
 * Handles tenant isolation, error handling, and logging.
 * Uses React Email for template rendering.
 */

import { Resend } from 'resend';
import { render } from '@react-email/components';
import type {
  EmailData,
  EmailSendResult,
  EmailServiceConfig,
  AppointmentConfirmationData,
  AppointmentReminderData,
  AppointmentCancellationData,
  AppointmentRescheduledData,
  AppointmentStaffNotificationData,
  LowStockAlertData,
  TreatmentReminderData,
  PaymentFailedAlertData,
  TestimonialRequestData,
  StaffInvitationData,
  TrialExpiringData,
  TrialExpiredData,
  TrialWelcomeData,
  TrialActivationNudgeData,
  TrialCheckinData,
  DataRetentionWarningData,
} from './types';
import { logEmailSend } from '../notifications/notification-logger';
import { resolveDefaultReplyTo } from './clinic-reply-to';
import {
  AppointmentConfirmationEmail,
  AppointmentReminderEmail,
  AppointmentCancellationEmail,
  AppointmentRescheduledEmail,
  AppointmentStaffNotificationEmail,
  BookingRequestNotificationEmail,
  LowStockAlertEmail,
  TreatmentReminderEmail,
  NewUserRegistrationEmail,
  NewSubscriptionPaymentEmail,
  PaymentFailedAlertEmail,
  TestimonialRequestEmail,
  StaffInvitationEmail,
  TrialExpiringEmail,
  TrialExpiredEmail,
  TrialWelcomeEmail,
  TrialActivationNudgeEmail,
  TrialCheckinEmail,
  DataRetentionWarningEmail,
} from './templates';
import { formatDateLong, formatDateTimeLong, formatDate, formatCurrency } from '../utils/date-format';
import { DEFAULT_CLINIC_TIME_ZONE } from '../clinic-timezone';

// Lazy-load Resend client to avoid initialization during build
let resendClient: Resend | null = null;
function getResendClient(): Resend {
  if (!resendClient) {
    const apiKey = process.env.RESEND_API_KEY || '';
    if (!apiKey) {
      throw new Error('RESEND_API_KEY is not configured');
    }
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

// Default configuration
const DEFAULT_CONFIG: EmailServiceConfig = {
  apiKey: process.env.RESEND_API_KEY || '',
  fromEmail: process.env.RESEND_FROM_EMAIL || 'notifications@vetify.pro',
  fromName: process.env.RESEND_FROM_NAME || 'Vetify',
  replyToEmail: process.env.RESEND_REPLY_TO || 'soporte@vetify.pro',
  enableLogging: true,
  dryRun: process.env.NODE_ENV === 'test',
};

/**
 * Send email using Resend
 */
export async function sendEmail(
  emailData: EmailData
): Promise<EmailSendResult> {
  try {
    // Dry run mode for testing - check BEFORE validating API key
    // This allows tests to run without needing a real API key
    if (DEFAULT_CONFIG.dryRun) {
      return {
        success: true,
        messageId: 'dry-run-' + Date.now(),
      };
    }

    // Validate environment variables (only when not in dry-run mode)
    if (!DEFAULT_CONFIG.apiKey) {
      throw new Error('RESEND_API_KEY is not configured');
    }

    // Get HTML content based on template
    const htmlContent = await renderTemplate(emailData);

    // Prepare email payload
    const from = emailData.from
      ? `${emailData.from.name} <${emailData.from.email}>`
      : `${DEFAULT_CONFIG.fromName} <${DEFAULT_CONFIG.fromEmail}>`;

    // Customer emails reply to the clinic; everything else to Vetify
    const replyTo =
      emailData.replyTo ||
      (await resolveDefaultReplyTo(emailData)) ||
      DEFAULT_CONFIG.replyToEmail;

    const payload = {
      from,
      to: emailData.to.email,
      subject: emailData.subject,
      html: htmlContent,
      replyTo,
      cc: emailData.cc?.map((r) => r.email),
      bcc: emailData.bcc?.map((r) => r.email),
    };

    // Send email via Resend
    const resend = getResendClient();
    const response = await resend.emails.send(payload);

    // Resend resolves (does not throw) on API errors such as an unverified
    // domain, so surface its error instead of a generic message.
    if (response.error) {
      throw new Error(`Resend error (${response.error.name}): ${response.error.message}`);
    }

    if (!response.data?.id) {
      throw new Error('Failed to send email: No message ID returned');
    }

    const result: EmailSendResult = {
      success: true,
      messageId: response.data.id,
    };

    // Log successful send
    await logEmailSend(emailData, result);

    return result;
  } catch (error) {
    console.error('[EMAIL] Failed to send email:', error);

    const result: EmailSendResult = {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      statusCode: error instanceof Error && 'statusCode' in error
        ? (error as { statusCode: number }).statusCode
        : 500,
    };

    // Log failed send
    await logEmailSend(emailData, result);

    return result;
  }
}

/**
 * Send appointment confirmation email
 */
export async function sendAppointmentConfirmation(
  data: AppointmentConfirmationData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send appointment reminder email
 */
export async function sendAppointmentReminder(
  data: AppointmentReminderData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send low stock alert email
 */
export async function sendLowStockAlert(
  data: LowStockAlertData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send treatment reminder email
 */
export async function sendTreatmentReminder(
  data: TreatmentReminderData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send appointment cancellation email
 */
export async function sendAppointmentCancellation(
  data: AppointmentCancellationData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send appointment rescheduled email
 */
export async function sendAppointmentRescheduled(
  data: AppointmentRescheduledData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send appointment staff notification email
 */
export async function sendAppointmentStaffNotification(
  data: AppointmentStaffNotificationData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Send testimonial request email
 */
export async function sendTestimonialRequest(
  data: TestimonialRequestData
): Promise<EmailSendResult> {
  return sendEmail(data);
}

/**
 * Render email template to HTML using React Email
 */
async function renderTemplate(emailData: EmailData): Promise<string> {
  // The server runs in UTC; clinic-facing dates must use the clinic's zone
  const timeZone = emailData.timeZone ?? DEFAULT_CLINIC_TIME_ZONE;
  switch (emailData.template) {
    case 'appointment-confirmation': {
      const d = emailData.data;
      const appointmentDateStr = formatDateLong(d.appointmentDate, timeZone);
      return await render(
        AppointmentConfirmationEmail({
          ownerName: d.ownerName,
          petName: d.petName,
          appointmentDate: appointmentDateStr,
          appointmentTime: d.appointmentTime,
          serviceName: d.serviceName,
          clinicName: d.clinicName,
          clinicAddress: d.clinicAddress,
          clinicPhone: d.clinicPhone,
          veterinarianName: d.veterinarianName,
          notes: d.notes,
        })
      );
    }

    case 'appointment-reminder': {
      const d = emailData.data;
      const appointmentDateStr = formatDateLong(d.appointmentDate, timeZone);
      return await render(
        AppointmentReminderEmail({
          ownerName: d.ownerName,
          petName: d.petName,
          appointmentDate: appointmentDateStr,
          appointmentTime: d.appointmentTime,
          serviceName: d.serviceName,
          clinicName: d.clinicName,
          clinicAddress: d.clinicAddress,
          clinicPhone: d.clinicPhone,
          veterinarianName: d.veterinarianName,
          hoursUntilAppointment: d.hoursUntilAppointment,
        })
      );
    }

    case 'appointment-cancellation': {
      const d = emailData.data;
      const appointmentDateStr = formatDateLong(d.appointmentDate, timeZone);
      return await render(
        AppointmentCancellationEmail({
          ownerName: d.ownerName,
          petName: d.petName,
          appointmentDate: appointmentDateStr,
          appointmentTime: d.appointmentTime,
          serviceName: d.serviceName,
          clinicName: d.clinicName,
          clinicPhone: d.clinicPhone,
          cancelledBy: d.cancelledBy,
          cancellationReason: d.cancellationReason,
        })
      );
    }

    case 'appointment-rescheduled': {
      const d = emailData.data;
      const previousDateStr = formatDateLong(d.previousDate, timeZone);
      const newDateStr = formatDateLong(d.newDate, timeZone);
      return await render(
        AppointmentRescheduledEmail({
          ownerName: d.ownerName,
          petName: d.petName,
          previousDate: previousDateStr,
          previousTime: d.previousTime,
          newDate: newDateStr,
          newTime: d.newTime,
          serviceName: d.serviceName,
          clinicName: d.clinicName,
          clinicAddress: d.clinicAddress,
          clinicPhone: d.clinicPhone,
          veterinarianName: d.veterinarianName,
        })
      );
    }

    case 'appointment-staff-notification': {
      const d = emailData.data;
      if (d.variant === 'booking-request') {
        return await render(
          BookingRequestNotificationEmail({
            staffName: d.staffName,
            petName: d.petName,
            ownerName: d.ownerName,
            ownerPhone: d.ownerPhone,
            ownerEmail: d.ownerEmail,
            requestedDate: d.requestedDate ? formatDateLong(d.requestedDate, timeZone) : undefined,
            requestedTime: d.requestedTime,
            serviceName: d.serviceName,
            clinicName: d.clinicName,
            notes: d.notes,
            dashboardUrl: d.dashboardUrl,
          })
        );
      }
      const appointmentDateStr = formatDateLong(d.appointmentDate, timeZone);
      return await render(
        AppointmentStaffNotificationEmail({
          staffName: d.staffName,
          petName: d.petName,
          petSpecies: d.petSpecies,
          petBreed: d.petBreed,
          ownerName: d.ownerName,
          ownerPhone: d.ownerPhone,
          appointmentDate: appointmentDateStr,
          appointmentTime: d.appointmentTime,
          serviceName: d.serviceName,
          clinicName: d.clinicName,
          notes: d.notes,
        })
      );
    }

    case 'low-stock-alert': {
      const d = emailData.data;
      const alertDateStr = formatDateTimeLong(d.alertDate, timeZone);
      return await render(
        LowStockAlertEmail({
          clinicName: d.clinicName,
          items: d.items,
          alertDate: alertDateStr,
          totalLowStockItems: d.totalLowStockItems,
        })
      );
    }

    case 'treatment-reminder': {
      const d = emailData.data;
      const dueDateStr = formatDateLong(d.dueDate);
      return await render(
        TreatmentReminderEmail({
          ownerName: d.ownerName,
          petName: d.petName,
          treatmentName: d.treatmentName,
          treatmentType: d.treatmentType,
          dueDate: dueDateStr,
          daysUntilDue: d.daysUntilDue,
          clinicName: d.clinicName,
          clinicPhone: d.clinicPhone,
          veterinarianName: d.veterinarianName,
          notes: d.notes,
        })
      );
    }

    case 'new-user-registration': {
      const d = emailData.data;
      const registrationDateStr = formatDateTimeLong(d.registrationDate, timeZone);
      const trialEndsStr = d.trialEndsAt
        ? formatDate(d.trialEndsAt, timeZone)
        : undefined;
      return await render(
        NewUserRegistrationEmail({
          userName: d.userName,
          userEmail: d.userEmail,
          tenantName: d.tenantName,
          tenantSlug: d.tenantSlug,
          adminTenantUrl: d.adminTenantUrl,
          registrationDate: registrationDateStr,
          planType: d.planType,
          trialEndsAt: trialEndsStr,
        })
      );
    }

    case 'new-subscription-payment': {
      const d = emailData.data;
      const paymentDateStr = formatDateTimeLong(d.paymentDate, timeZone);
      const formattedAmount = formatCurrency(d.planAmount / 100, d.currency.toUpperCase());
      return await render(
        NewSubscriptionPaymentEmail({
          userName: d.userName,
          userEmail: d.userEmail,
          tenantName: d.tenantName,
          tenantSlug: d.tenantSlug,
          adminTenantUrl: d.adminTenantUrl,
          planName: d.planName,
          formattedAmount,
          billingInterval: d.billingInterval,
          paymentDate: paymentDateStr,
          stripeCustomerId: d.stripeCustomerId,
          stripeSubscriptionId: d.stripeSubscriptionId,
        })
      );
    }

    case 'payment-failed-alert': {
      const d = (emailData as PaymentFailedAlertData).data;
      const failureDateStr = formatDateTimeLong(d.failureDate, timeZone);
      const formattedAmount = d.amountDue && d.currency
        ? formatCurrency(d.amountDue / 100, d.currency.toUpperCase())
        : undefined;
      return await render(
        PaymentFailedAlertEmail({
          tenantName: d.tenantName,
          tenantSlug: d.tenantSlug,
          adminTenantUrl: d.adminTenantUrl,
          userName: d.userName,
          userEmail: d.userEmail,
          failureReason: d.failureReason,
          invoiceId: d.invoiceId,
          formattedAmount,
          stripeCustomerId: d.stripeCustomerId,
          stripeSubscriptionId: d.stripeSubscriptionId,
          failureDate: failureDateStr,
        })
      );
    }

    case 'testimonial-request': {
      const d = emailData.data;
      const appointmentDateStr = formatDateLong(d.appointmentDate, timeZone);
      return await render(
        TestimonialRequestEmail({
          ownerName: d.ownerName,
          petName: d.petName,
          serviceName: d.serviceName,
          appointmentDate: appointmentDateStr,
          clinicName: d.clinicName,
          clinicSlug: d.clinicSlug,
          baseUrl: d.baseUrl,
        })
      );
    }

    case 'staff-invitation': {
      const d = (emailData as StaffInvitationData).data;
      return await render(
        StaffInvitationEmail({
          staffName: d.staffName,
          email: d.email,
          clinicName: d.clinicName,
          position: d.position,
          inviteUrl: d.inviteUrl,
          expirationDays: d.expirationDays,
        })
      );
    }

    case 'trial-expiring': {
      const d = (emailData as TrialExpiringData).data;
      const trialEndsDateStr = formatDateLong(d.trialEndsDate, timeZone);
      return await render(
        TrialExpiringEmail({
          clinicName: d.clinicName,
          ownerName: d.ownerName,
          daysRemaining: d.daysRemaining,
          trialEndsDate: trialEndsDateStr,
          upgradeUrl: d.upgradeUrl,
        })
      );
    }

    case 'trial-expired': {
      const d = (emailData as TrialExpiredData).data;
      const expiredDateStr = formatDateLong(d.expiredDate, timeZone);
      return await render(
        TrialExpiredEmail({
          clinicName: d.clinicName,
          ownerName: d.ownerName,
          expiredDate: expiredDateStr,
          upgradeUrl: d.upgradeUrl,
        })
      );
    }

    case 'trial-welcome': {
      const d = (emailData as TrialWelcomeData).data;
      const trialEndsDateStr = formatDateLong(d.trialEndsDate, timeZone);
      return await render(
        TrialWelcomeEmail({
          clinicName: d.clinicName,
          ownerName: d.ownerName,
          trialEndsDate: trialEndsDateStr,
          createPetUrl: d.createPetUrl,
          dashboardUrl: d.dashboardUrl,
        })
      );
    }

    case 'trial-activation-nudge': {
      const d = (emailData as TrialActivationNudgeData).data;
      return await render(
        TrialActivationNudgeEmail({
          clinicName: d.clinicName,
          ownerName: d.ownerName,
          createPetUrl: d.createPetUrl,
        })
      );
    }

    case 'trial-checkin': {
      const d = (emailData as TrialCheckinData).data;
      return await render(
        TrialCheckinEmail({
          clinicName: d.clinicName,
          ownerName: d.ownerName,
          dashboardUrl: d.dashboardUrl,
        })
      );
    }

    case 'data-retention-warning': {
      const d = (emailData as DataRetentionWarningData).data;
      const deletionDateStr = formatDateLong(d.deletionDate, timeZone);
      return await render(
        DataRetentionWarningEmail({
          clinicName: d.clinicName,
          ownerName: d.ownerName,
          daysRemaining: d.daysRemaining,
          deletionDate: deletionDateStr,
          reactivateUrl: d.reactivateUrl,
        })
      );
    }

    default:
      throw new Error(`Unknown template: ${(emailData as EmailData).template}`);
  }
}

/**
 * Validate email address format
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Get email service configuration
 */
export function getEmailConfig(): EmailServiceConfig {
  return { ...DEFAULT_CONFIG };
}
