import { headers } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { runAfterResponse } from '@/lib/after-response';
import * as Sentry from '@sentry/nextjs';
import { stripe, handleSubscriptionChange } from '../../../../lib/payments/stripe';
import { isPermanentError } from '../../../../lib/payments/webhook-errors';
import { cancelSupersededSubscriptions } from '../../../../lib/payments/superseded-subscriptions';
import { notifyNewSubscriptionPayment, notifyPaymentFailed } from '../../../../lib/email/admin-notifications';
import { prisma } from '../../../../lib/prisma';
import { incrementPromotionRedemptions } from '../../../../lib/promotions/queries';
import { markConversionConverted } from '../../../../lib/referrals/queries';
import { notifyReferralConversion, notifyPartnerReferralSuccess } from '../../../../lib/email/referral-notifications';
import { OWNER_STAFF_QUERY } from '../../../../lib/email/clinic-reply-to';
import { createLogger } from '../../../../lib/logger';
import Stripe from 'stripe';
import { Prisma } from '@prisma/client';

const log = createLogger('stripe.webhook');

/**
 * Best-effort update of the persisted webhook event status. Never throws —
 * a logging failure must not turn a successfully-processed webhook into a 500
 * (which would make Stripe retry an event whose side effects already ran).
 */
async function markEventStatus(
  eventId: string,
  status: 'PROCESSED' | 'FAILED',
  error?: string
): Promise<void> {
  try {
    await prisma.stripeWebhookEvent.update({
      where: { id: eventId },
      data: {
        status,
        error: error ?? null,
        processedAt: status === 'PROCESSED' ? new Date() : null,
      },
    });
  } catch (e) {
    log.error('Failed to update StripeWebhookEvent status', {
      eventId,
      status,
      err: e instanceof Error ? e.message : String(e),
    });
  }
}

type SubscriptionRef = string | { id: string } | null | undefined;

/**
 * Subscription an invoice belongs to, or null for one-off invoices. Events
 * sent in API version 2025-03-31.basil or later name it under
 * parent.subscription_details; earlier ones on invoice.subscription.
 */
function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parent = (
    invoice as { parent?: { subscription_details?: { subscription?: SubscriptionRef } | null } | null }
  ).parent;
  const ref: SubscriptionRef = invoice.subscription ?? parent?.subscription_details?.subscription;
  if (!ref) return null;
  return typeof ref === 'string' ? ref : ref.id;
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const headersList = await headers();
  const signature = headersList.get('stripe-signature');

  if (!signature) {
    log.warn('Rejected: no stripe-signature header');
    return NextResponse.json(
      { error: 'No se encontró la firma' },
      { status: 400 }
    );
  }

  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    log.error('Misconfigured: STRIPE_WEBHOOK_SECRET is not set');
    return NextResponse.json(
      { error: 'Webhook secret not configured' },
      { status: 500 }
    );
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (error) {
    log.warn('Rejected: signature verification failed', {
      err: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: 'Firma inválida' },
      { status: 400 }
    );
  }

  // Per-event logger so every downstream line is tagged with the event id/type.
  const elog = log.child({ eventId: event.id, type: event.type, livemode: event.livemode });
  elog.info('Event verified');

  // ── Idempotency guard ──────────────────────────────────────────────────
  // Stripe delivers at-least-once: the same event can arrive multiple times
  // (network retries, our own 500s). The primary key is the Stripe event id,
  // so a redelivery collides on INSERT. If we already PROCESSED it, skip —
  // otherwise the non-idempotent side effects (referral commissions, promo
  // redemptions) would run twice and double-count real money.
  try {
    await prisma.stripeWebhookEvent.create({
      data: {
        id: event.id,
        type: event.type,
        livemode: event.livemode,
        apiVersion: event.api_version ?? null,
        status: 'RECEIVED',
      },
    });
  } catch (dedupeError) {
    if (
      dedupeError instanceof Prisma.PrismaClientKnownRequestError &&
      dedupeError.code === 'P2002'
    ) {
      const existing = await prisma.stripeWebhookEvent.findUnique({
        where: { id: event.id },
      });
      if (existing?.status === 'PROCESSED') {
        elog.info('Duplicate event already processed — skipping');
        return NextResponse.json({ received: true, duplicate: true, event_type: event.type });
      }
      // A previous attempt was recorded but never finished (crash / transient
      // failure). Allow reprocessing and bump the attempt counter for audit.
      await prisma.stripeWebhookEvent.update({
        where: { id: event.id },
        data: { attempts: { increment: 1 }, status: 'RECEIVED', error: null },
      });
      elog.warn('Reprocessing previously-unfinished event');
    } else {
      // Persisting the dedupe record failed for some other reason. Don't drop
      // the event — log and continue processing (better duplicate-risk than
      // silently losing a payment event).
      elog.error('Failed to record event for idempotency', {
        err: dedupeError instanceof Error ? dedupeError.message : String(dedupeError),
      });
    }
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        elog.info('Processing checkout.session.completed', {
          sessionId: session.id,
          mode: session.mode,
          paymentStatus: session.payment_status,
        });

        if (session.mode === 'subscription' && session.subscription) {
          const subscription = await stripe.subscriptions.retrieve(
            session.subscription as string
          );

          const customerId = subscription.customer as string;

          const syncSuccess = await handleSubscriptionChange(subscription);
          if (!syncSuccess) {
            elog.error('handleSubscriptionChange returned false', {
              stage: 'checkout.session.completed',
              subscriptionId: subscription.id,
              customerId,
            });
            Sentry.captureMessage('Webhook: subscription sync failed on checkout.session.completed', {
              level: 'error',
              tags: { category: 'payments', issue: 'sync_failed' },
              contexts: {
                subscription: {
                  id: subscription.id,
                  status: subscription.status,
                  customer: customerId,
                },
              },
            });
            await markEventStatus(event.id, 'FAILED', 'sync_failed:checkout.session.completed');
            return NextResponse.json(
              { error: 'Subscription sync failed', subscriptionId: subscription.id },
              { status: 500 }
            );
          }
          elog.info('Subscription processed successfully', { subscriptionId: subscription.id });

          // The new subscription is paid (or in its Stripe trial) and synced:
          // only now cancel the ones it replaces, trialing ones included.
          // Checkout creation no longer cancels anything, so an abandoned
          // session leaves the clinic's plan intact. A failure here throws,
          // Stripe redelivers and the idempotency keys make the retry safe.
          const cancelledIds = await cancelSupersededSubscriptions(stripe, subscription);
          if (cancelledIds.length > 0) {
            elog.info('Canceled superseded subscriptions', { subscriptionIds: cancelledIds });
          }

          // Track promotion redemption if this checkout used a FREE_TRIAL promotion
          try {
            const promotionId = subscription.metadata?.promotionId;
            if (promotionId) {
              const success = await incrementPromotionRedemptions(promotionId);
              elog.info('Promotion redemption recorded', { promotionId, success });
            }
          } catch (promoError) {
            // Log but don't fail the webhook
            elog.error('Error tracking promotion redemption', {
              err: promoError instanceof Error ? promoError.message : String(promoError),
            });
          }
        } else {
          elog.info('Session is not a subscription or missing subscription ID');
        }
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        // Sync what Stripe returns to our pinned API version, not the event
        // object: events sent in 2025-05-28.basil or later carry no
        // current_period_start/end, which the sync needs. A deleted
        // subscription is still retrievable, as canceled.
        const subscription = await stripe.subscriptions.retrieve(
          (event.data.object as Stripe.Subscription).id
        );
        elog.info('Processing subscription change', {
          subscriptionId: subscription.id,
          status: subscription.status,
        });

        const updateSuccess = await handleSubscriptionChange(subscription);
        if (!updateSuccess) {
          elog.error('handleSubscriptionChange returned false', {
            stage: event.type,
            subscriptionId: subscription.id,
            status: subscription.status,
            customer: subscription.customer,
          });
          Sentry.captureMessage(`Webhook: subscription sync failed on ${event.type}`, {
            level: 'error',
            tags: { category: 'payments', issue: 'sync_failed' },
            contexts: {
              subscription: {
                id: subscription.id,
                status: subscription.status,
                customer: subscription.customer as string,
              },
            },
          });
          await markEventStatus(event.id, 'FAILED', `sync_failed:${event.type}`);
          return NextResponse.json(
            { error: 'Subscription sync failed', subscriptionId: subscription.id },
            { status: 500 }
          );
        }
        elog.info('Subscription update processed successfully', { subscriptionId: subscription.id });
        break;
      }
      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice;
        const invoiceSubscriptionId = getInvoiceSubscriptionId(invoice);
        elog.info('Processing invoice.payment_succeeded', {
          invoiceId: invoice.id,
          subscriptionId: invoiceSubscriptionId ?? undefined,
          amountPaid: invoice.amount_paid,
        });

        if (invoiceSubscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(invoiceSubscriptionId);
          const invoiceSyncSuccess = await handleSubscriptionChange(subscription);
          if (invoiceSyncSuccess === false) {
            // The payment itself succeeded, so we don't 500 (that would make
            // Stripe retry a charge that already cleared, and customer.subscription.updated
            // will re-attempt the sync anyway). But surface it: a paid invoice
            // that failed to sync means a paying customer may lack access.
            elog.error('handleSubscriptionChange returned false', {
              stage: 'invoice.payment_succeeded',
              subscriptionId: subscription.id,
              customer: invoice.customer,
            });
            Sentry.captureMessage('Webhook: subscription sync failed on invoice.payment_succeeded', {
              level: 'warning',
              tags: { category: 'payments', issue: 'sync_failed_invoice' },
              contexts: {
                subscription: {
                  id: subscription.id,
                  status: subscription.status,
                  customer: invoice.customer as string,
                },
              },
            });
          }
          elog.info('Invoice payment processed', { invoiceId: invoice.id });

          // Send admin notification for successful payment (non-blocking)
          try {
            // Get tenant and user information from Stripe customer
            const customer = await stripe.customers.retrieve(
              invoice.customer as string
            ) as Stripe.Customer;

            if (customer.metadata?.tenantId) {
              const tenant = await prisma.tenant.findUnique({
                where: { id: customer.metadata.tenantId },
                include: {
                  staff: OWNER_STAFF_QUERY,
                },
              });

              if (tenant && tenant.staff[0]) {
                const planItem = subscription.items.data[0];
                const planName = planItem.price.nickname || 'Plan Desconocido';
                const amount = invoice.amount_paid;
                const currency = invoice.currency;
                const billingInterval = planItem.price.recurring?.interval === 'year' ? 'year' : 'month';

                const paymentNotification: Parameters<typeof notifyNewSubscriptionPayment>[0] = {
                  userName: tenant.staff[0].name || 'Usuario',
                  userEmail: tenant.staff[0].email,
                  tenantId: tenant.id,
                  tenantName: tenant.name,
                  tenantSlug: tenant.slug,
                  planName,
                  planAmount: amount,
                  currency,
                  billingInterval,
                  stripeCustomerId: customer.id,
                  stripeSubscriptionId: subscription.id,
                };
                runAfterResponse(
                  () => notifyNewSubscriptionPayment(paymentNotification).catch(notifError => {
                    elog.error('Failed to send payment notification', {
                      err: notifError instanceof Error ? notifError.message : String(notifError),
                    });
                  }),
                  '[STRIPE_WEBHOOK] Failed to send payment notification:'
                );
              }
            }
          } catch (notifError) {
            // Log but don't fail the webhook
            elog.error('Error preparing payment notification', {
              err: notifError instanceof Error ? notifError.message : String(notifError),
            });
          }

          // Track referral conversion if this subscription was referred
          try {
            const referralCodeId = subscription.metadata?.referralCodeId;
            if (referralCodeId) {
              const custForRef = await stripe.customers.retrieve(invoice.customer as string) as Stripe.Customer;
              const refTenantId = custForRef.metadata?.tenantId;
              if (refTenantId) {
                const planKey = subscription.metadata?.planKey || 'unknown';
                const amount = invoice.amount_paid / 100;
                const conversion = await markConversionConverted(refTenantId, planKey, amount);
                if (conversion) {
                  elog.info('Referral conversion tracked', {
                    tenantId: refTenantId,
                    commission: conversion.commissionAmount,
                  });

                  // Fetch partner + code info for notifications
                  const refConversion = await prisma.referralConversion.findUnique({
                    where: { id: conversion.id },
                    include: {
                      partner: { select: { name: true, email: true } },
                      code: { select: { code: true } },
                      tenant: { select: { name: true } },
                    },
                  });

                  if (refConversion) {
                    // Notify admin (after the response)
                    runAfterResponse(
                      () => notifyReferralConversion({
                        partnerName: refConversion.partner.name,
                        partnerEmail: refConversion.partner.email,
                        referralCode: refConversion.code.code,
                        tenantName: refConversion.tenant.name,
                        planKey,
                        subscriptionAmount: amount,
                        commissionPercent: Number(refConversion.commissionPercent),
                        commissionAmount: Number(refConversion.commissionAmount),
                      }).catch(e => elog.error('Referral admin notification error', {
                        err: e instanceof Error ? e.message : String(e),
                      })),
                      '[STRIPE_WEBHOOK] Referral admin notification error:'
                    );

                    // Notify partner (after the response)
                    runAfterResponse(
                      () => notifyPartnerReferralSuccess({
                        partnerEmail: refConversion.partner.email,
                        partnerName: refConversion.partner.name,
                        tenantName: refConversion.tenant.name,
                        commissionAmount: Number(refConversion.commissionAmount),
                      }).catch(e => elog.error('Referral partner notification error', {
                        err: e instanceof Error ? e.message : String(e),
                      })),
                      '[STRIPE_WEBHOOK] Referral partner notification error:'
                    );
                  }
                }
              }
            }
          } catch (refError) {
            elog.error('Error tracking referral conversion', {
              err: refError instanceof Error ? refError.message : String(refError),
            });
          }
        }
        break;
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const failedSubscriptionId = getInvoiceSubscriptionId(invoice) ?? undefined;
        elog.warn('Processing invoice.payment_failed', {
          invoiceId: invoice.id,
          subscriptionId: failedSubscriptionId,
          customer: invoice.customer as string,
        });

        // Capture in Sentry
        Sentry.captureMessage('Stripe invoice.payment_failed', {
          level: 'error',
          tags: {
            category: 'payments',
            invoiceId: invoice.id,
            customerId: invoice.customer as string,
          },
          contexts: {
            invoice: {
              id: invoice.id,
              subscription: failedSubscriptionId,
              status: invoice.status,
              amount_due: invoice.amount_due,
              currency: invoice.currency,
              customer: invoice.customer as string,
            },
          },
        });

        // Send admin notification (non-blocking)
        try {
          const customer = await stripe.customers.retrieve(
            invoice.customer as string
          ) as Stripe.Customer;

          const tenantId = customer.metadata?.tenantId;
          let tenantName = customer.name || customer.email || 'Desconocido';
          let tenantSlug = '';
          let ownerName: string | undefined;
          let ownerEmail: string | undefined;

          if (tenantId) {
            const tenant = await prisma.tenant.findUnique({
              where: { id: tenantId },
              include: {
                staff: OWNER_STAFF_QUERY,
              },
            });

            if (tenant) {
              tenantName = tenant.name;
              tenantSlug = tenant.slug;
              if (tenant.staff[0]) {
                ownerName = tenant.staff[0].name || undefined;
                ownerEmail = tenant.staff[0].email;
              }
            }
          }

          const failedNotification = {
            tenantName,
            tenantSlug,
            userName: ownerName,
            userEmail: ownerEmail,
            failureReason: 'Pago de factura fallido en Stripe',
            invoiceId: invoice.id,
            amountDue: invoice.amount_due,
            currency: invoice.currency,
            stripeCustomerId: customer.id,
            stripeSubscriptionId: failedSubscriptionId,
          };
          runAfterResponse(
            () => notifyPaymentFailed(failedNotification).catch(notifError => {
              elog.error('Failed to send payment failed notification', {
                err: notifError instanceof Error ? notifError.message : String(notifError),
              });
            }),
            '[STRIPE_WEBHOOK] Failed to send payment failed notification:'
          );
        } catch (notifError) {
          elog.error('Error preparing payment failed notification', {
            err: notifError instanceof Error ? notifError.message : String(notifError),
          });
        }

        break;
      }
      default: {
        elog.info('Unhandled event type');
      }
    }

    await markEventStatus(event.id, 'PROCESSED');
    elog.info('Event processed successfully');
    return NextResponse.json({ received: true, event_type: event.type });
  } catch (error) {
    const permanent = isPermanentError(error);
    const message = error instanceof Error ? error.message : 'Unknown error';

    await markEventStatus(event.id, 'FAILED', message);
    Sentry.captureException(error, {
      level: permanent ? 'error' : 'warning',
      tags: {
        category: 'payments',
        issue: 'webhook_processing_error',
        retryable: String(!permanent),
      },
      contexts: { event: { id: event.id, type: event.type } },
    });

    if (permanent) {
      // A code/data bug that will fail identically on every retry. Acknowledge
      // the event (2xx) so Stripe stops redelivering, and rely on Sentry to
      // surface it. Retrying for ~3 days would only add noise.
      elog.error('Permanent error — acknowledging to stop retries', { err: message });
      return NextResponse.json(
        { received: true, error: 'permanent_failure', details: message },
        { status: 200 }
      );
    }

    // Transient (DB blip, Stripe rate limit, network). Return 500 so Stripe
    // redelivers and we get another chance.
    elog.error('Transient error — returning 500 for Stripe retry', { err: message });
    return NextResponse.json(
      { error: 'Error al procesar webhook', details: message },
      { status: 500 }
    );
  }
}
