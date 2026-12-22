// app/layout.tsx
import { Inter } from 'next/font/google'

// Force dynamic rendering for all pages to prevent static generation issues with Kinde Auth
export const dynamic = 'force-dynamic'
import './globals.css'
import { Providers } from './providers'
import type { Viewport } from 'next'
import { Metadata } from 'next'
import {AuthProvider} from '../AuthProvider';
import { ConditionalLayout } from '../components/ConditionalLayout';
import { getSessionHint } from '@/lib/session-hint';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { UpdatePrompt, InstallPrompt, ConnectionStatus } from '@/components/pwa';
import {
  createHomePageSEO,
  generateMetadata,
  generateOrganizationSchema,
  generateSoftwareApplicationSchema,
  generateWebSiteSchema,
} from '@/lib/seo';
import { StructuredData } from '@/components/seo/StructuredData';
import { UmamiAnalytics } from '@/components/analytics/UmamiAnalytics';


const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
})

// Generate SEO metadata using the new SEO library
const seoConfig = createHomePageSEO('es');
export const metadata: Metadata = {
  ...generateMetadata(seoConfig, 'es'),
  // Favicon configuration
  icons: {
    icon: [
      { url: '/favicon/favicon.ico' },
      { url: '/favicon/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
    ],
    apple: [
      { url: '/favicon/apple-touch-icon.png' },
    ],
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Vetify',
  },
  // Additional metadata
  authors: [{ name: 'Vetify Team' }],
  creator: 'Vetify',
  publisher: 'Vetify',
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#75a99c' },
    { media: '(prefers-color-scheme: dark)', color: '#1f2937' },
  ],
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Lets the public navbar skip the user requests for anonymous visitors
  const hasSession = await getSessionHint();

  // Generate structured data for organization, software application, and website
  const organizationSchema = generateOrganizationSchema('es', {
    socialLinks: [
      // Add your actual social media links when available
    ],
  });

  const softwareSchema = generateSoftwareApplicationSchema('es', {
    price: '449', // Early adopter discounted price
    priceCurrency: 'MXN',
  });

  const websiteSchema = generateWebSiteSchema('es');

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Structured Data (JSON-LD) */}
        <StructuredData data={[organizationSchema, softwareSchema, websiteSchema]} />
      </head>
      <body className={inter.className}>
        <ErrorBoundary>
          <AuthProvider>
            <Providers>
              {/* Connection status indicator */}
              <ConnectionStatus />
              <ConditionalLayout hasSession={hasSession}>
                {children}
              </ConditionalLayout>
              {/* PWA Notifications */}
              <UpdatePrompt />
              <InstallPrompt />
            </Providers>
          </AuthProvider>
        </ErrorBoundary>

        {/* Umami Analytics - excluded on /invite to prevent JSON-LD processing conflicts */}
        <UmamiAnalytics />

        {/* Meta Pixel: loaded by MetaPixelProvider on marketing routes only (never here) */}
      </body>
    </html>
  )
}