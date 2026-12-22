'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { useSubscription } from '../../hooks/useSubscription';
import { COMPLETE_PLANS } from '../../lib/pricing-config';
import { formatBillingAmount, localizePlanPrices, resolveBillingCurrency } from '../../lib/pricing-localization';
import { BILLING_PRICES, type BillingPlanKey } from '../../lib/payments/billing-prices';
import { Check, Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { Tenant } from '@prisma/client';
import type { PricingPlan, APIPlan, SubscriptionData } from './types';
import type { DowngradeValidation } from '../../lib/downgrade-validation';
import { trackViewContent } from '@/lib/analytics/meta-events';
import { resolveCurrentPlanKey } from '@/lib/pricing/current-plan';
import { resolveLocalPlanId, resolvePlanFeatures } from '@/lib/pricing/api-plan';

interface PricingPageEnhancedProps {
  tenant?: Tenant | null;
  /** Billing currency guessed server-side from geo IP for anonymous viewers. */
  initialBillingCurrency?: string;
  /**
   * Server-side hint: false when the request has no session cookie, so the
   * auth check is skipped. Defaults to true (ask the API, as before).
   */
  hasSession?: boolean;
}

export function PricingPageEnhanced({ tenant, initialBillingCurrency, hasSession = true }: PricingPageEnhancedProps) {
  const [isYearly, setIsYearly] = useState(false);
  const [showUpgradeInfo, setShowUpgradeInfo] = useState(false);

  // Moneda de cobro del viewer: geo (anónimo) hasta que /api/subscription/current
  // responda con la del tenant (usuario autenticado)
  const [billingCurrency, setBillingCurrency] = useState(
    resolveBillingCurrency(initialBillingCurrency)
  );

  // Subscription state management
  const [userPlan, setUserPlan] = useState<string | null>(null);
  const [upgradeOptions, setUpgradeOptions] = useState<string[]>([]);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [subscriptionData, setSubscriptionData] = useState<SubscriptionData | null>(null);

  // Estados para datos dinámicos de pricing desde Stripe
  const [pricingPlans, setPricingPlans] = useState<PricingPlan[]>([]);
  const [pricingLoading, setPricingLoading] = useState(true);
  const [pricingError, setPricingError] = useState<string | null>(null);

  // Estado para promoción activa desde la base de datos
  const [activePromotion, setActivePromotion] = useState<{
    code: string;
    discountPercent: number;
    durationMonths: number;
    badgeText: string;
    description: string;
    applicablePlans: string[];
    stripeCouponId: string | null;
    promotionType?: string;
    trialDays?: number | null;
    spotsRemaining?: number | null;
    isSoldOut?: boolean;
  } | null>(null);
  const [promotionLoading, setPromotionLoading] = useState(true);

  // Mantenemos planName por compatibilidad pero no lo usamos directamente
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { planName } = useSubscription(tenant || null);

  // Function to load subscription data
  const loadSubscriptionData = useCallback(async () => {
    try {
      const response = await fetch('/api/subscription/current');

      if (response.ok) {
        const data = await response.json();
        setSubscriptionData(data);

        // Un usuario autenticado ve los precios en SU moneda de cobro
        if (data.billingCurrency) {
          setBillingCurrency(resolveBillingCurrency(data.billingCurrency));
        }

        // Detectar plan actual: los tenants en trial sin suscripción de Stripe
        // no tienen plan actual — todos los planes deben ser seleccionables
        const urlParams = new URLSearchParams(window.location.search);
        const detectedPlanKey = resolveCurrentPlanKey(data, urlParams.get('currentPlan'));

        if (detectedPlanKey) {
          setUserPlan(detectedPlanKey);
          setUpgradeOptions(getAvailableUpgrades(detectedPlanKey));
        } else {
          setUserPlan(null);
          setUpgradeOptions(['basico', 'profesional', 'corporativo']);
        }
      } else {
        setUserPlan(null);
        setUpgradeOptions([]);
      }
    } catch (error) {
      console.error('Error loading subscription data:', error);
      setUserPlan(null);
      setUpgradeOptions([]);
    }
  }, []);

  // Verificar autenticación al cargar
  useEffect(() => {
    const checkAuth = async () => {
      try {
        // Check if user came from settings
        const urlParams = new URLSearchParams(window.location.search);
        const fromSettings = urlParams.get('from') === 'settings';
        setShowUpgradeInfo(fromSettings);

        // Sin cookie de sesión /api/auth/me solo puede responder 401, que el
        // navegador registra como error en cada visita anónima
        const authenticated = hasSession ? (await fetch('/api/auth/me')).ok : false;

        setIsAuthenticated(authenticated);

        if (authenticated) {
          await loadSubscriptionData();

          const pendingCheckout = localStorage.getItem('pendingCheckout');

          if (pendingCheckout) {
            try {
              const checkoutData = JSON.parse(pendingCheckout);
              localStorage.removeItem('pendingCheckout');

              // Only send planKey and billingInterval - let the server resolve the correct price ID
              // This ensures we always use the correct TEST/LIVE price ID based on server environment
              const response = await fetch('/api/checkout', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  planKey: checkoutData.planKey,
                  billingInterval: checkoutData.billingInterval
                }),
              });

              if (response.ok) {
                const data = await response.json();
                if (data.url) {
                  window.location.href = data.url;
                }
              } else {
                const errorData = await response.json().catch(() => ({}));
                if (errorData.redirectUrl) {
                  window.location.href = errorData.redirectUrl;
                }
              }
            } catch (error) {
              console.error('Error processing pending checkout:', error);
              localStorage.removeItem('pendingCheckout');
            }
          }
        }
      } catch (error) {
        console.error('Error checking authentication:', error);
        setIsAuthenticated(false);
      } finally {
        setIsCheckingAuth(false);
      }
    };

    checkAuth();
  }, [loadSubscriptionData, hasSession]);

  // Cargar promoción activa desde la API pública
  useEffect(() => {
    const loadActivePromotion = async () => {
      try {
        setPromotionLoading(true);
        const response = await fetch('/api/public/promotion');
        if (response.ok) {
          const data = await response.json();
          if (data.success && data.active && data.promotion) {
            setActivePromotion(data.promotion);
          } else {
            setActivePromotion(null);
          }
        }
      } catch (error) {
        console.error('Error loading promotion:', error);
        setActivePromotion(null);
      } finally {
        setPromotionLoading(false);
      }
    };

    loadActivePromotion();
  }, []);

  // Get available upgrades based on current plan
  const getAvailableUpgrades = (currentPlan: string): string[] => {
    const planHierarchy = ['basico', 'profesional', 'corporativo'];
    const currentIndex = planHierarchy.indexOf(currentPlan);

    if (currentIndex === -1) {
      return planHierarchy;
    }

    return planHierarchy.slice(currentIndex + 1);
  };

  // Cargar datos de pricing desde la API de Stripe
  useEffect(() => {
    const loadPricingData = async () => {
      try {
        setPricingLoading(true);
        setPricingError(null);

        const response = await fetch('/api/pricing');

        if (!response.ok) {
          throw new Error(`Failed to fetch pricing: ${response.status}`);
        }

        const data = await response.json();

        if (!data.success || !data.plans) {
          throw new Error('Invalid pricing data received');
        }

        // Si la API devuelve vacío, usar fallback local silenciosamente
        if (data.plans.length === 0) {
          // IMPORTANT: Use placeholder IDs - actual price IDs will be resolved server-side
          // This avoids client-side access to isStripeInLiveMode() which requires secret env vars
          const fallbackPlans = Object.entries(COMPLETE_PLANS).map(([, plan]) => {
            const planKey = plan.key.toLowerCase();

            return {
              id: planKey,
              name: plan.name,
              description: plan.description,
              features: plan.features.map(f => f.name),
              prices: {
                monthly: {
                  id: `RESOLVE_SERVER_SIDE_${planKey}_monthly`,
                  unitAmount: plan.monthlyPrice * 100,
                  currency: 'mxn',
                  interval: 'month' as const,
                  intervalCount: 1
                },
                yearly: {
                  id: `RESOLVE_SERVER_SIDE_${planKey}_yearly`,
                  unitAmount: plan.yearlyPrice * 100,
                  currency: 'mxn',
                  interval: 'year' as const,
                  intervalCount: 1
                }
              }
            };
          });

          setPricingPlans(fallbackPlans);
          setPricingError(null);
          setPricingLoading(false);
          return; // Salir temprano para evitar procesamiento adicional
        }

        const transformedPlans: PricingPlan[] = data.plans.map((plan: APIPlan) => {
          // El plan se identifica por el planKey que resuelve la API: los IDs
          // de producto de Stripe cambian entre test y live
          const localId = resolveLocalPlanId(plan);

          // Features de la configuración local si Stripe no las proporciona
          const planFeatures = resolvePlanFeatures(plan);

          return {
            id: localId,
            name: plan.name,
            description: plan.description || `Plan ${plan.name}`,
            features: planFeatures,
            prices: {
              monthly: plan.prices.monthly,
              yearly: plan.prices.yearly
            }
          };
        });

        // Siempre agregar el plan Corporativo desde la configuración local (cotización personalizada)
        // IMPORTANT: Use placeholder IDs - actual price IDs will be resolved server-side
        const corporativoConfig = COMPLETE_PLANS.CORPORATIVO;

        const corporativoPlan: PricingPlan = {
          id: 'corporativo',
          name: corporativoConfig.name,
          description: corporativoConfig.description,
          features: corporativoConfig.features.map(f => f.name),
          prices: {
            monthly: {
              id: 'RESOLVE_SERVER_SIDE_corporativo_monthly',
              unitAmount: corporativoConfig.monthlyPrice * 100,
              currency: 'mxn',
              interval: 'month',
              intervalCount: 1
            },
            yearly: {
              id: 'RESOLVE_SERVER_SIDE_corporativo_yearly',
              unitAmount: corporativoConfig.yearlyPrice * 100,
              currency: 'mxn',
              interval: 'year',
              intervalCount: 1
            }
          }
        };

        // Combinar planes de la API con el plan Corporativo
        const allPlans = [...transformedPlans, corporativoPlan];
        setPricingPlans(allPlans);

      } catch (error) {
        console.error('Error loading pricing data:', error);

        // Fallback a configuración local si la API falla
        // IMPORTANT: Use placeholder IDs - actual price IDs will be resolved server-side
        // This avoids client-side access to isStripeInLiveMode() which requires secret env vars
        const fallbackPlans = Object.entries(COMPLETE_PLANS).map(([, plan]) => {
          const planKey = plan.key.toLowerCase();

          return {
            id: planKey,
            name: plan.name,
            description: plan.description,
            features: plan.features.map(f => f.name),
            prices: {
              monthly: {
                id: `RESOLVE_SERVER_SIDE_${planKey}_monthly`,
                unitAmount: plan.monthlyPrice * 100,
                currency: 'mxn',
                interval: 'month',
                intervalCount: 1
              },
              yearly: {
                id: `RESOLVE_SERVER_SIDE_${planKey}_yearly`,
                unitAmount: plan.yearlyPrice * 100,
                currency: 'mxn',
                interval: 'year',
                intervalCount: 1
              }
            }
          };
        });

        setPricingPlans(fallbackPlans);
        setPricingError(null);
      } finally {
        setPricingLoading(false);
      }
    };

    loadPricingData();
  }, []);

  // Track ViewContent event when pricing page is viewed
  useEffect(() => {
    trackViewContent({
      content_type: 'pricing',
      content_name: 'Pricing Page',
      currency: 'MXN'
    });
  }, []); // Empty dependency array = run once on mount

  // Determinar el estado del plan para cada tarjeta
  const getPlanStatus = (productId: string) => {
    if (!isAuthenticated || !userPlan) {
      return { isCurrentPlan: false, isUpgrade: false, isDowngrade: false };
    }

    const isCurrentPlan = userPlan === productId;
    const isUpgrade = upgradeOptions.includes(productId);

    const planHierarchy = ['basico', 'profesional', 'corporativo'];
    const currentIndex = planHierarchy.indexOf(userPlan || '');
    const targetIndex = planHierarchy.indexOf(productId);
    const isDowngrade = currentIndex > targetIndex && targetIndex !== -1;

    return { isCurrentPlan, isUpgrade, isDowngrade };
  };

  // Obtener precios para cada producto según el intervalo seleccionado
  // Los planes llegan en MXN (Stripe/fallbacks); si el viewer cobra en otra
  // moneda se sustituyen los montos desde la tabla canónica, así los cálculos
  // de descuento/ahorro siguen funcionando sin conversión.
  const localizedPlans = useMemo(
    () => localizePlanPrices(pricingPlans, billingCurrency),
    [pricingPlans, billingCurrency]
  );

  const getProductPrice = (productId: string) => {
    const plan = localizedPlans.find(p => p.id === productId);
    if (!plan) return null;

    return isYearly ? plan.prices.yearly : plan.prices.monthly;
  };

  // Formatear un monto en minor units de la moneda activa (CLP es zero-decimal)
  const formatPriceFromCents = (amountInCents: number) => {
    return formatBillingAmount(Math.round(amountInCents), billingCurrency);
  };

  // Precio mensual de lista en la moneda activa, en minor units
  const listMonthlyMinor = (productId: string) => {
    const table = BILLING_PRICES[productId.toUpperCase() as BillingPlanKey];
    return table ? table.monthly[billingCurrency] : 0;
  };

  // Aplicar descuento del 25% (Early Adopter)
  const applyEarlyAdopterDiscount = (amountInCents: number) => {
    const discountedAmount = amountInCents * 0.75; // 25% OFF = 75% del precio original
    return Math.round(discountedAmount);
  };

  // Calcular descuento anual
  const calculateAnnualDiscount = (productId: string) => {
    const plan = localizedPlans.find(p => p.id === productId);
    if (!plan || !plan.prices.monthly || !plan.prices.yearly) return 0;

    const monthlyTotal = plan.prices.monthly.unitAmount * 12;
    const yearlyTotal = plan.prices.yearly.unitAmount;
    return Math.round((1 - yearlyTotal / monthlyTotal) * 100);
  };

  // Manejar registro y checkout
  // Don't store priceId in localStorage - let the server resolve it after auth
  // This avoids potential issues with stale/wrong price IDs
  const handleRegisterAndCheckout = (_priceId: string, planKey: string) => {
    const checkoutData = {
      planKey: planKey.toUpperCase(),
      billingInterval: isYearly ? 'annual' : 'monthly'
    };

    localStorage.setItem('pendingCheckout', JSON.stringify(checkoutData));
    window.location.href = `/api/auth/register?post_login_redirect_url=${encodeURIComponent('/precios')}`;
  };

  // Modal functions for downgrade handling
  const showDowngradeBlockerModal = (validation: DowngradeValidation) => {
    const blockerMessages = validation.blockers.map((blocker) => blocker.message).join('\n\n');
    const suggestions = validation.blockers.map((blocker) => blocker.suggestion).filter(Boolean).join('\n\n');

    alert(`❌ No puedes cambiar a este plan por las siguientes razones:\n\n${blockerMessages}\n\n📋 Para poder hacer este cambio:\n${suggestions}`);
  };

  const showDowngradeWarningModal = (validation: DowngradeValidation): Promise<boolean> => {
    return new Promise((resolve) => {
      const warningMessages = validation.warnings.map((warning) => `• ${warning.description}`).join('\n');
      const confirmed = confirm(`⚠️ Advertencia: Este cambio de plan resultará en pérdida de funcionalidades:\n\n${warningMessages}\n\n¿Estás seguro de que deseas continuar?`);
      resolve(confirmed);
    });
  };

  const handleCheckout = async (priceId: string, planKey: string) => {
    if (!isAuthenticated) {
      handleRegisterAndCheckout(priceId, planKey);
      return;
    }

    try {
      // Validar si es un downgrade antes de proceder
      if (subscriptionData?.hasSubscription) {
        try {
          const validationResponse = await fetch('/api/plans/validate-downgrade', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              targetPlanKey: planKey.toUpperCase()
            }),
          });

          if (validationResponse.ok) {
            const validationData = await validationResponse.json();

            if (validationData.isDowngrade && !validationData.canProceed) {
              showDowngradeBlockerModal(validationData.validation);
              return;
            }

            if (validationData.isDowngrade && validationData.canProceed && validationData.validation.warnings.length > 0) {
              const shouldContinue = await showDowngradeWarningModal(validationData.validation);
              if (!shouldContinue) {
                return;
              }
            }
          }
        } catch (validationError) {
          console.warn('Downgrade validation failed, proceeding anyway:', validationError);
        }
      }

      // Don't send priceId if it's a placeholder - let the server resolve it
      // This avoids client-side access to isStripeInLiveMode() which requires secret env vars
      const shouldSendPriceId = priceId && !priceId.startsWith('RESOLVE_SERVER_SIDE_');

      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...(shouldSendPriceId && { priceId }),
          planKey: planKey.toUpperCase(),
          billingInterval: isYearly ? 'annual' : 'monthly'
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        if (errorData.redirectUrl) {
          window.location.href = errorData.redirectUrl;
          return;
        }

        if (response.status === 401) {
          window.location.href = `/api/auth/login?post_login_redirect_url=${encodeURIComponent('/precios')}`;
          return;
        }

        const errorMessage = errorData.error || `Error ${response.status}: ${response.statusText}`;
        throw new Error(errorMessage);
      }

      const data = await response.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error('No se recibió URL de checkout');
      }
    } catch (error) {
      console.error('Error en checkout:', error);

      if (error instanceof Error) {
        alert(`Error al procesar el checkout: ${error.message}`);
      } else {
        alert('Error desconocido al procesar el checkout');
      }
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="w-full min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-muted-foreground">Verificando autenticación...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-gradient-to-b from-background to-muted/30">
      {/* Header Section */}
      <div className="relative overflow-hidden">
        {/* Decorative background elements */}
        <div className="absolute inset-0 -z-10">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-primary/5 rounded-full blur-3xl"></div>
          <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-primary/5 rounded-full blur-3xl"></div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <div className="text-center space-y-4">
            {/* Promotional Banner - Only shows when promotion is active */}
            {activePromotion && !promotionLoading ? (
              <div className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-orange-500/10 to-pink-500/10 px-4 py-2 border border-orange-500/20">
                <Sparkles className="h-4 w-4 text-orange-500" />
                <span className="text-sm font-medium text-foreground">
                  {activePromotion.badgeText}: <span className="text-orange-500 font-bold">{activePromotion.description}</span>
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-primary/10 text-primary rounded-full text-sm font-medium">
                <Sparkles className="h-4 w-4" />
                <span>Planes profesionales para veterinarias</span>
              </div>
            )}

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-foreground">
              {showUpgradeInfo && isAuthenticated ? 'Actualiza tu Plan' : 'Precios simples y'} <span className="text-primary">{showUpgradeInfo && isAuthenticated ? '' : 'transparentes'}</span>
            </h1>

            <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
              {showUpgradeInfo && isAuthenticated
                ? 'Elige el plan que mejor se adapte al crecimiento de tu clínica'
                : activePromotion?.promotionType === 'FREE_TRIAL' && !activePromotion?.isSoldOut
                ? 'Gestiona tu clínica veterinaria de manera profesional. Usa Vetify gratis por 6 meses.'
                : 'Gestiona tu clínica veterinaria de manera profesional. Todos los planes incluyen 30 días gratis.'}
            </p>

            {/* Info Banner when coming from settings */}
            {showUpgradeInfo && isAuthenticated && userPlan && (
              <div className="mt-6 max-w-2xl mx-auto">
                <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0">
                      <svg className="h-5 w-5 text-blue-600 dark:text-blue-400" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                      </svg>
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-blue-900 dark:text-blue-100">
                        Tu plan actual: <span className="font-bold capitalize">{userPlan}</span>
                      </p>
                      <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
                        Los planes superiores están resaltados. Para cambiar a un plan inferior, contacta a nuestro equipo de soporte.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Billing Toggle */}
            <div className="flex items-center justify-center gap-4 pt-6">
              <span className={`text-sm font-medium transition-colors ${!isYearly ? 'text-foreground' : 'text-muted-foreground'}`}>
                Mensual
              </span>
              <button
                onClick={() => setIsYearly(!isYearly)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
                  isYearly ? 'bg-primary' : 'bg-input'
                }`}
                aria-label="Toggle billing period"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-background shadow-lg transition-transform ${
                    isYearly ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              <span className={`text-sm font-medium transition-colors ${isYearly ? 'text-foreground' : 'text-muted-foreground'}`}>
                Anual
              </span>
              {isYearly && (
                <Badge className="bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20">
                  Ahorra hasta 20%
                </Badge>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Pricing Cards */}
      {pricingLoading && (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          <span className="ml-3 text-muted-foreground">Cargando planes...</span>
        </div>
      )}

      {pricingError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8">
          <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
            <p className="text-destructive">Error al cargar los planes: {pricingError}</p>
          </div>
        </div>
      )}

      {!pricingLoading && !pricingError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20 pt-16">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 gap-y-16 items-stretch">
            {localizedPlans.map((product: PricingPlan) => {
              const price = getProductPrice(product.id);
              const { isCurrentPlan, isUpgrade, isDowngrade } = getPlanStatus(product.id);
              const planConfig = COMPLETE_PLANS[product.id.toUpperCase() as keyof typeof COMPLETE_PLANS];

              if (!price) return null;

              const isPopular = planConfig?.popular;

              return (
                <div key={product.id} className={`relative ${isPopular ? 'mt-10' : 'mt-8'} flex flex-col h-full`}>
                  {/* Current Plan or Popular Badge - Outside the card */}
                  {isCurrentPlan ? (
                    <div className="absolute left-1/2 -translate-x-1/2 z-20 whitespace-nowrap -top-4">
                      <Badge className="bg-green-600 text-white border-green-700 px-4 py-1 text-sm font-semibold">
                        TU PLAN ACTUAL
                      </Badge>
                    </div>
                  ) : planConfig?.badge && (
                    <div className={`absolute left-1/2 -translate-x-1/2 z-20 whitespace-nowrap ${isPopular ? '-top-4' : '-top-3'}`}>
                      <Badge className={`${planConfig.badgeColor} px-4 py-1 text-sm font-semibold`}>
                        {planConfig.badge}
                      </Badge>
                    </div>
                  )}

                  {/* Pricing Card */}
                  <div
                    className={`relative flex flex-col flex-1 h-full rounded-2xl border-2 transition-all duration-300 ${
                      isCurrentPlan
                        ? 'border-green-500 shadow-lg shadow-green-500/20 bg-green-50/50 dark:bg-green-950/10'
                        : isPopular
                        ? 'border-primary shadow-lg shadow-primary/20 scale-105 origin-top'
                        : 'border-border hover:border-primary/50 hover:shadow-md'
                    } bg-card overflow-hidden`}
                  >

                  {/* Card Header */}
                  <div className={`px-6 pt-8 pb-6 ${isPopular ? 'bg-primary/5' : ''}`}>
                    <h3 className="text-2xl font-bold text-foreground mb-2">
                      {product.name}
                    </h3>
                    <p className="text-sm text-muted-foreground mb-6">
                      {product.description}
                    </p>

                    {/* Pricing */}
                    <div className="space-y-2">
                      {product.id === 'corporativo' ? (
                        <div className="flex flex-col gap-2">
                          <span className="text-4xl font-bold text-foreground">
                            Cotización
                          </span>
                          <p className="text-sm text-muted-foreground">
                            Precio personalizado según tus necesidades
                          </p>
                        </div>
                      ) : activePromotion && !promotionLoading && activePromotion.promotionType === 'FREE_TRIAL' && !activePromotion.isSoldOut ? (
                        <>
                          {/* FREE_TRIAL Promotion — $0/mes */}
                          {(() => {
                            const originalMonthly = formatBillingAmount(listMonthlyMinor(product.id), billingCurrency)

                            return (
                              <>
                                <div className="flex items-center gap-2 mb-2">
                                  <Sparkles className="h-4 w-4 text-green-500" />
                                  <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20 text-xs font-semibold">
                                    GRATIS
                                  </Badge>
                                </div>

                                <div className="flex items-baseline gap-1">
                                  <span className="text-4xl font-bold text-green-600">
                                    $0
                                  </span>
                                  <span className="text-muted-foreground">/mes</span>
                                </div>

                                <div className="flex items-center gap-2 text-sm">
                                  <span className="text-muted-foreground line-through">
                                    {originalMonthly}/mes
                                  </span>
                                </div>

                                <p className="text-xs text-green-600 dark:text-green-400">
                                  Por {activePromotion.durationMonths} meses • Luego {originalMonthly}/mes
                                </p>

                                {activePromotion.spotsRemaining !== null && activePromotion.spotsRemaining !== undefined && (
                                  <p className="text-xs font-medium text-orange-500 mt-1">
                                    Quedan {activePromotion.spotsRemaining} lugares
                                  </p>
                                )}

                                <p className="text-xs text-muted-foreground mt-1">
                                  Se requiere tarjeta de crédito
                                </p>
                              </>
                            )
                          })()}
                        </>
                      ) : activePromotion && !promotionLoading && activePromotion.promotionType !== 'FREE_TRIAL' ? (
                        <>
                          {/* DISCOUNT Promotion — percentage off */}
                          {(() => {
                            const originalPriceCents = isYearly ? price.unitAmount / 12 : price.unitAmount
                            const discountedPriceCents = Math.round(originalPriceCents * (1 - activePromotion.discountPercent / 100))
                            const savingsPerMonthMinor = Math.round(originalPriceCents - discountedPriceCents)
                            const originalMonthly = formatBillingAmount(listMonthlyMinor(product.id), billingCurrency)

                            return (
                              <>
                                <div className="flex items-center gap-2 mb-2">
                                  <Sparkles className="h-4 w-4 text-orange-500" />
                                  <Badge className="bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20 text-xs font-semibold">
                                    {activePromotion.discountPercent}% OFF
                                  </Badge>
                                </div>

                                <div className="flex items-baseline gap-1">
                                  <span className="text-4xl font-bold text-foreground">
                                    {formatPriceFromCents(discountedPriceCents)}
                                  </span>
                                  <span className="text-muted-foreground">/mes</span>
                                </div>

                                <div className="flex items-center gap-2 text-sm">
                                  <span className="text-muted-foreground line-through">
                                    {originalMonthly}/mes
                                  </span>
                                  <span className="text-orange-500 dark:text-orange-400 font-medium">
                                    Ahorras {formatBillingAmount(savingsPerMonthMinor, billingCurrency)}/mes
                                  </span>
                                </div>

                                <p className="text-xs text-orange-600 dark:text-orange-400">
                                  Por {activePromotion.durationMonths} meses • Luego {originalMonthly}/mes
                                </p>

                                {isYearly && (
                                  <div className="space-y-1 mt-2 pt-2 border-t border-border">
                                    <p className="text-sm text-muted-foreground">
                                      Facturado anualmente: {formatPriceFromCents(price.unitAmount)}
                                    </p>
                                    <p className="text-sm font-medium text-green-600 dark:text-green-400">
                                      Ahorra {calculateAnnualDiscount(product.id)}% vs mensual
                                    </p>
                                  </div>
                                )}
                              </>
                            )
                          })()}
                        </>
                      ) : (
                        <>
                          {/* Regular Pricing */}
                          <div className="flex items-baseline gap-1">
                            <span className="text-4xl font-bold text-foreground">
                              {formatPriceFromCents(isYearly ? price.unitAmount / 12 : price.unitAmount)}
                            </span>
                            <span className="text-muted-foreground">/mes</span>
                          </div>

                          {isYearly && (
                            <div className="space-y-1 mt-2 pt-2 border-t border-border">
                              <p className="text-sm text-muted-foreground">
                                Facturado anualmente: {formatPriceFromCents(price.unitAmount)}
                              </p>
                              <p className="text-sm font-medium text-green-600 dark:text-green-400">
                                Ahorra {calculateAnnualDiscount(product.id)}% vs mensual
                              </p>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Features List */}
                  <div className="flex-1 px-6 py-6 space-y-3">
                    {product.features && Array.isArray(product.features) && product.features.map((feature, index) => (
                      <div key={index} className="flex items-start gap-3">
                        <div className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center mt-0.5">
                          <Check className="h-3 w-3 text-primary" />
                        </div>
                        <span className="text-sm text-foreground">
                          {typeof feature === 'string' ? feature : ''}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* CTA Button */}
                  <div className="px-6 pb-6">
                    {isCurrentPlan ? (
                      <div className="space-y-2">
                        <Button
                          disabled
                          className="w-full bg-muted text-muted-foreground cursor-not-allowed"
                          size="lg"
                        >
                          Plan Actual
                        </Button>
                        <p className="text-xs text-center text-muted-foreground">
                          Puedes gestionar tu plan desde Configuración
                        </p>
                      </div>
                    ) : product.id === 'corporativo' ? (
                      <Link href="/contacto">
                        <Button
                          className="w-full"
                          size="lg"
                        >
                          Contactar Ventas
                        </Button>
                      </Link>
                    ) : isDowngrade && isAuthenticated ? (
                      <div className="space-y-2">
                        <Link href="/contacto?asunto=downgrade" className="w-full">
                          <Button
                            variant="outline"
                            className="w-full border-yellow-500 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-50 dark:hover:bg-yellow-950/20"
                            size="lg"
                          >
                            Contactar Soporte
                          </Button>
                        </Link>
                        <p className="text-xs text-center text-muted-foreground">
                          Un cambio a un plan inferior requiere validación de datos
                        </p>
                      </div>
                    ) : !isAuthenticated ? (
                      <Button
                        onClick={() => handleRegisterAndCheckout(price.id, product.id)}
                        className={`w-full ${isPopular ? 'bg-primary hover:bg-primary/90' : ''}`}
                        size="lg"
                      >
                        {activePromotion?.promotionType === 'FREE_TRIAL' && !activePromotion?.isSoldOut
                          ? 'Obtener 6 Meses Gratis'
                          : 'Iniciar Prueba Gratuita'}
                      </Button>
                    ) : (
                      <Button
                        onClick={() => handleCheckout(price.id, product.id)}
                        className={`w-full ${isPopular ? 'bg-primary hover:bg-primary/90' : ''}`}
                        size="lg"
                      >
                        {isUpgrade ? `Actualizar a ${product.name}` :
                         activePromotion?.promotionType === 'FREE_TRIAL' && !activePromotion?.isSoldOut ? 'Obtener 6 Meses Gratis' :
                         subscriptionData?.subscriptionStatus && !['ACTIVE', 'TRIALING'].includes(subscriptionData.subscriptionStatus) ? 'Suscribirse Ahora' : 'Iniciar Prueba Gratuita'}
                      </Button>
                    )}
                  </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Info */}
      <div className="bg-card border-t border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          {!isAuthenticated && (
            <div className="mb-8 p-4 bg-primary/10 border border-primary/20 rounded-lg">
              <p className="text-center text-foreground font-medium">
                {activePromotion?.promotionType === 'FREE_TRIAL' && !activePromotion?.isSoldOut
                  ? '🚀 ¡Obtén 6 meses gratis! Solo necesitas crear una cuenta'
                  : '🚀 ¡Comienza tu prueba gratuita de 30 días! Solo necesitas crear una cuenta'}
              </p>
            </div>
          )}
          <div className="text-center space-y-2 text-sm text-muted-foreground">
            <p>
              {activePromotion?.promotionType === 'FREE_TRIAL' && !activePromotion?.isSoldOut
                ? <>✅ <strong className="text-foreground">6 meses gratis</strong> para las primeras {activePromotion.spotsRemaining !== null ? `${activePromotion.spotsRemaining} clínicas` : 'clínicas'} • Se requiere tarjeta de crédito</>
                : <>✅ Todos los planes incluyen <strong className="text-foreground">30 días de prueba gratuita</strong></>}
            </p>
            <p>✅ Cancela en cualquier momento • Sin contratos • Soporte en español</p>
            <p>
              ¿Necesitas ayuda para elegir? <Link href="/contacto" className="text-primary hover:underline">Contacta con nosotros</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
