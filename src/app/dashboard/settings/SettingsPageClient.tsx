'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { ServiceManagement } from '../../../components/settings/ServiceManagement';
import { BusinessHoursSettings } from '../../../components/settings/BusinessHoursSettings';
import { CurrencySettings } from '../../../components/settings/CurrencySettings';
import { NotificationSettings } from '../../../components/settings/NotificationSettings';
import { SubscriptionManager } from '../../../components/subscription';
import type { TenantWithPlan } from '@/types';
import type { SubscriptionDenialReason } from '@/lib/subscription/denial-reason';
import {
  Settings,
  Wrench,
  Clock,
  Bell,
  Shield,
  Building2,
  CreditCard,
  Globe,
  QrCode,
  BarChart3,
  Lock,
  Key,
  Coins,
  Webhook
} from 'lucide-react';
import { PublicPageSettings } from '../../../components/settings/PublicPageSettings';
import { QrCodeGenerator } from '../../../components/settings/QrCodeGenerator';
import { LandingAnalyticsSection } from '../../../components/analytics/LandingAnalyticsSection';
import { ApiKeyManagement, WebhookConfig } from '../../../components/api';
import { FeatureGate } from '../../../components/features/FeatureGate';

const settingsSections = [
  {
    id: 'public-page',
    title: 'Página Pública',
    description: 'Configura la landing page de tu clínica',
    icon: Globe,
    component: 'public-page',
    requiresSubscription: true
  },
  {
    id: 'qr-codes',
    title: 'Códigos QR',
    description: 'Genera códigos QR para tu página pública',
    icon: QrCode,
    component: 'qr-codes',
    requiresSubscription: true
  },
  {
    id: 'analytics',
    title: 'Estadísticas',
    description: 'Analiza las visitas y conversiones de tu página pública',
    icon: BarChart3,
    component: 'analytics',
    requiresSubscription: true
  },
  {
    id: 'business-hours',
    title: 'Horarios de Atención',
    description: 'Configure los días y horarios de trabajo de su clínica',
    icon: Clock,
    component: 'business-hours',
    requiresSubscription: true
  },
  {
    id: 'services',
    title: 'Servicios',
    description: 'Gestione los servicios que ofrece su clínica',
    icon: Wrench,
    component: 'services',
    requiresSubscription: true
  },
  {
    id: 'regional',
    title: 'Moneda y Región',
    description: 'Defina la moneda y el impuesto de su país',
    icon: Coins,
    component: 'regional',
    requiresSubscription: true
  },
  {
    id: 'subscription',
    title: 'Subscripción y Facturación',
    description: 'Gestione su plan y métodos de pago',
    icon: CreditCard,
    component: 'subscription',
    requiresSubscription: false
  },
  {
    id: 'notifications',
    title: 'Notificaciones',
    description: 'Configure recordatorios y alertas automáticas',
    icon: Bell,
    component: 'notifications',
    requiresSubscription: true
  },
  {
    id: 'api',
    title: 'API y Desarrolladores',
    description: 'Gestiona las claves de API para integraciones',
    icon: Key,
    component: 'api',
    requiresSubscription: true,
    requiresFeature: 'apiAccess'
  },
  {
    id: 'webhooks',
    title: 'Webhooks',
    description: 'Recibe notificaciones en tu sistema cuando ocurren eventos en tu clínica',
    icon: Webhook,
    component: 'webhooks',
    requiresSubscription: true,
    requiresFeature: 'apiAccess'
  },
  {
    id: 'security',
    title: 'Seguridad',
    description: 'Configure la seguridad y autenticación',
    icon: Shield,
    component: 'security',
    comingSoon: true,
    requiresSubscription: true
  },
  {
    id: 'clinic-info',
    title: 'Información de la Clínica',
    description: 'Actualice los datos de su clínica',
    icon: Building2,
    component: 'clinic-info',
    comingSoon: true,
    requiresSubscription: true
  }
];

interface SettingsPageClientProps {
  tenant: TenantWithPlan;
  isActiveSubscription: boolean;
  /** Why the clinic has no access; only read when isActiveSubscription is false */
  denialReason?: SubscriptionDenialReason;
}

const DENIAL_NOTICE: Record<SubscriptionDenialReason, string> = {
  trial_expired:
    'Tu período de prueba ha expirado. Suscríbete para acceder a todas las opciones de configuración.',
  subscription_expired:
    'Tu suscripción ha expirado. Renueva tu plan para acceder a todas las opciones de configuración.',
};

export function SettingsPageClient({
  tenant,
  isActiveSubscription,
  denialReason = 'trial_expired',
}: SettingsPageClientProps) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');

  // Default to subscription tab if no active subscription, otherwise use URL param or default
  const getInitialSection = () => {
    if (!isActiveSubscription) return 'subscription';
    if (tabParam && settingsSections.some(s => s.id === tabParam)) return tabParam;
    return 'public-page';
  };

  const [activeSection, setActiveSection] = useState(getInitialSection());

  const handleSectionChange = (sectionId: string) => {
    const section = settingsSections.find(s => s.id === sectionId);
    // Prevent switching to restricted tabs if no active subscription
    if (!isActiveSubscription && section?.requiresSubscription) return;
    // Prevent switching to coming soon tabs
    if (section?.comingSoon) return;
    setActiveSection(sectionId);
  };

  const renderActiveComponent = () => {
    switch (activeSection) {
      case 'public-page':
        return <PublicPageSettings tenantId={tenant.id} />;
      case 'qr-codes':
        return <QrCodeGenerator tenantId={tenant.id} />;
      case 'analytics':
        return <LandingAnalyticsSection publicPageEnabled={tenant.publicPageEnabled ?? false} />;
      case 'business-hours':
        return <BusinessHoursSettings tenantId={tenant.id} />;
      case 'services':
        return <ServiceManagement tenantId={tenant.id} />;
      case 'regional':
        return <CurrencySettings />;
      case 'subscription':
        return <SubscriptionManager tenant={tenant} isActiveSubscription={isActiveSubscription} />;
      case 'notifications':
        return <NotificationSettings tenantId={tenant.id} />;
      case 'api':
        return (
          <FeatureGate
            feature="apiAccess"
            upgradeMessage="El acceso a la API requiere el plan Corporativo"
          >
            <ApiKeyManagement tenantId={tenant.id} />
          </FeatureGate>
        );
      case 'webhooks':
        return (
          <FeatureGate
            feature="apiAccess"
            upgradeMessage="Los webhooks requieren el plan Corporativo"
          >
            <WebhookConfig />
          </FeatureGate>
        );
      default:
        return (
          <div className="text-center py-12">
            <Settings className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
              Próximamente
            </h3>
            <p className="text-gray-500 dark:text-gray-400">
              Esta sección estará disponible pronto.
            </p>
          </div>
        );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Configuración</h1>
        <p className="text-gray-600 dark:text-gray-300">
          Gestiona la configuración de tu clínica veterinaria
        </p>
      </div>

      {/* Warning banner for expired subscription */}
      {!isActiveSubscription && (
        <div
          className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4"
          data-testid="subscription-denial-notice"
        >
          <p className="text-amber-800 dark:text-amber-200 text-sm">
            {DENIAL_NOTICE[denialReason]}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Settings Navigation */}
        <div className="lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Configuración</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <nav className="space-y-1" data-testid="settings-tabs">
                {settingsSections.map((section) => {
                  const Icon = section.icon;
                  const isLocked = !isActiveSubscription && section.requiresSubscription;
                  const isDisabled = section.comingSoon || isLocked;

                  return (
                    <button
                      key={section.id}
                      onClick={() => handleSectionChange(section.id)}
                      className={`w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-medium rounded-none transition-colors ${
                        activeSection === section.id
                          ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border-r-2 border-blue-700 dark:border-blue-400'
                          : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/50'
                      } ${isDisabled ? 'opacity-60 cursor-not-allowed' : ''}`}
                      disabled={isDisabled}
                      data-testid={`settings-tab-${section.id}`}
                    >
                      <Icon className="h-4 w-4 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          {section.title}
                          {section.comingSoon && (
                            <Badge variant="secondary" className="text-xs">
                              Próximamente
                            </Badge>
                          )}
                          {isLocked && !section.comingSoon && (
                            <Lock className="h-3 w-3 text-amber-500" />
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </nav>
            </CardContent>
          </Card>
        </div>

        {/* Settings Content */}
        <div className="lg:col-span-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {(() => {
                  const currentSection = settingsSections.find(s => s.id === activeSection);
                  const Icon = currentSection?.icon || Settings;
                  return (
                    <>
                      <Icon className="h-5 w-5" />
                      {currentSection?.title || 'Configuración'}
                    </>
                  );
                })()}
              </CardTitle>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {settingsSections.find(s => s.id === activeSection)?.description}
              </p>
            </CardHeader>
            <CardContent>
              {renderActiveComponent()}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
