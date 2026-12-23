# Vetify - Veterinary Practice Management Platform

A comprehensive, multi-tenant SaaS platform for veterinary practices built with Next.js 15, React 19, and TypeScript. Features include appointment management, pet health records, inventory tracking, client communication via WhatsApp, and subscription-based access control.

## 🎉 Latest Release

**Current version: v1.17.0 (December 2026).** Production runs at [www.vetify.pro](https://www.vetify.pro).

The full history lives in [`CHANGELOG.md`](CHANGELOG.md), on the [Releases](https://github.com/Ealanisln/vetify/releases) page, and in the app at [`/actualizaciones`](https://www.vetify.pro/actualizaciones).

Highlights of 2026:
- 💵 **Cash in and cash out, safer cash drawer close** (v1.17.0): register cash movements, see the difference before closing, pick the payment method at the point of sale
- 📅 **Public booking requests** (v1.16.0): the clinic gets an email for each request and reviews pending ones from the dashboard
- ⏳ **Payment grace period** (v1.16.0): a clinic keeps access for 7 days after a failed subscription charge
- 🔗 **Webhooks in Settings** (v1.14.0, v1.15.0): Corporativo clinics configure webhooks, see delivery history and rotate secrets
- 🩺 **Medical record follow-ups** (v1.13.0): schedule a follow-up from the record, next-dose dates, inventory products as medication
- ✉️ **Trial activation emails and first-run guidance** (v1.12.0)
- 💱 **Local currency billing** (v1.11.0): subscriptions charged in MXN, CLP, COP or USD, plus a display currency per clinic
- 🧾 **Single-step onboarding and Stripe webhook hardening** (v1.9.0): idempotent webhook, structured logging, Stripe health check
- 🔒 **Row Level Security on every multi-tenant table** (v1.8.0)
- 📡 **Error tracking on self-hosted GlitchTip** (v1.7.0)
- 🗄️ **90-day data retention** (v1.6.0) and the **referral system** (v1.5.0)

## 🚀 Quick Start

```bash
# Install dependencies
pnpm install

# Setup environment
cp .env.example .env.local
# Configure your environment variables

# Run database migrations
pnpm prisma migrate dev

# Start development server
pnpm dev
```

Visit `http://localhost:3000` to access the application.

## 📦 Tech Stack

### Core Framework
| Technology | Version | Purpose |
|------------|---------|---------|
| **Next.js** | 15.5.29 | React framework with App Router, Server Components, Server Actions |
| **React** | 19.1.0 | UI library with latest concurrent features |
| **TypeScript** | 5.x | Type-safe development |

### Frontend
| Technology | Purpose |
|------------|---------|
| **Tailwind CSS** | Utility-first CSS framework |
| **Framer Motion** | Animations and transitions |
| **Headless UI** | Accessible UI components |
| **Heroicons / Lucide** | Icon libraries |
| **React Hook Form + Zod** | Form handling and validation |
| **FullCalendar** | Appointment calendar component |
| **Recharts** | Data visualization charts |
| **next-themes** | Dark/light mode support |

### Backend & Database
| Technology | Purpose |
|------------|---------|
| **PostgreSQL** | Primary database |
| **Prisma ORM** | Database client and migrations |
| **Supabase** | Database hosting, file storage, Row Level Security |

### Authentication & Security
| Technology | Purpose |
|------------|---------|
| **Kinde Auth** | OAuth, session management, multi-tenant auth |
| **Upstash Redis** | Rate limiting and caching |
| **Zod** | Input validation and sanitization |
| **CSRF Protection** | Token-based state protection |

### Payments & Email
| Technology | Purpose |
|------------|---------|
| **Stripe** | Subscriptions, trials, payment processing |
| **Resend** | Transactional emails (confirmations, invitations) |
| **React Email** | Email template components |

### Content & Media
| Technology | Purpose |
|------------|---------|
| **Cloudinary** | Image optimization and storage |
| **jsPDF** | PDF generation for reports |
| **ExcelJS** | Excel export functionality |
| **QRCode.react** | QR code generation |

### PWA & Performance
| Technology | Purpose |
|------------|---------|
| **next-pwa** | Progressive Web App support |
| **SWR** | Data fetching with caching |
| **@vercel/og** | Open Graph image generation |

### Testing
| Technology | Purpose |
|------------|---------|
| **Jest** | Unit and integration testing |
| **React Testing Library** | Component testing |
| **Playwright** | End-to-end testing |
| **MSW** | API mocking |

### Monitoring & DevOps
| Technology | Purpose |
|------------|---------|
| **Sentry SDK + GlitchTip** | Error tracking, reported to a self-hosted GlitchTip instance |
| **Husky** | Git hooks for code quality |
| **lint-staged** | Pre-commit linting |
| **ESLint** | Code linting |

## 🛠️ Development

### Prerequisites
- Node.js >= 20.9.0
- pnpm 10.20.0
- PostgreSQL database
- Supabase account
- Stripe account (for payments)
- Resend account (for emails)
- Kinde Auth account

### Available Commands

#### Development
```bash
pnpm dev                      # Start dev server (localhost:3000)
pnpm build                    # Production build
pnpm start                    # Start production server
pnpm lint                     # Run ESLint
pnpm typecheck                # Run the TypeScript compiler without emitting
```

#### Database
```bash
pnpm prisma generate          # Generate Prisma Client
pnpm prisma migrate dev       # Create and apply migrations
pnpm prisma migrate deploy    # Apply migrations (production)
pnpm prisma studio            # Open Prisma Studio GUI
```

#### Database Migration & RLS
```bash
pnpm tsx scripts/verify-migration.ts    # Verify database migration integrity
pnpm tsx scripts/test-rls-policies.ts   # Test Row Level Security policies
pnpm tsx scripts/export-dev-data.ts     # Export development data to JSON
```

#### Testing
```bash
pnpm test                     # Run all unit tests
pnpm test:watch               # Run tests in watch mode
pnpm test:unit                # Run unit tests only
pnpm test:integration         # Run integration tests
pnpm test:e2e                 # Run Playwright E2E tests
pnpm test:e2e:ui              # Run E2E tests with UI
pnpm test:coverage            # Generate coverage report
pnpm test:security            # Run security tests
pnpm test:components          # Run component tests
pnpm test:critical            # Run critical tests before deploy
```

#### Environment Management
```bash
pnpm env:show                 # Show current environment config
pnpm env:localhost            # Configure for localhost
pnpm env:development          # Configure for development
```

#### Stripe & Payments
```bash
pnpm stripe:verify            # Verify Stripe configuration
pnpm stripe:setup             # Setup Stripe products and prices
pnpm stripe:cleanup           # Clean up duplicate subscriptions
pnpm pricing:sync             # Verify pricing synchronization
pnpm trial:status             # Check subscription status
pnpm trial:fix                # Fix trial status for tenants with incorrect status
```

#### Deployment
```bash
pnpm vercel-build             # Build for Vercel
pnpm build:production         # Production build with migrations
pnpm deploy:check             # Check deployment readiness
pnpm test:post-deploy:prod    # Read-only smoke suite against production
```

## 📁 Project Structure

```
vetify/
├── src/
│   ├── app/                  # Next.js App Router
│   │   ├── actions/          # Server Actions
│   │   ├── api/              # API Routes
│   │   ├── dashboard/        # Main dashboard (protected)
│   │   ├── admin/            # Super admin interface
│   │   └── layout.tsx        # Root layout
│   ├── components/
│   │   ├── ui/               # UI components
│   │   ├── features/         # Feature components
│   │   └── subscription/     # Subscription components
│   ├── lib/
│   │   ├── prisma.ts         # Prisma client
│   │   ├── auth.ts           # Authentication utilities
│   │   ├── security/         # Security utilities
│   │   ├── payments/         # Stripe integration
│   │   └── trial/            # Trial management
│   ├── hooks/                # React hooks
│   ├── types/                # TypeScript definitions
│   └── middleware.ts         # Edge middleware
├── .github/workflows/        # CI, post-deploy validation, GitHub releases
├── docs/                    # Guides and runbooks
├── gitbook-docs/            # GitBook documentation
├── prisma/                  # Database schema & migrations
├── public/                  # Static assets
├── scripts/                 # Utility scripts
├── tests/                   # Test files
├── next.config.js           # Next.js config (also tailwind, jest, playwright and tsconfig at the root)
├── vercel.json              # Vercel crons and build settings
├── CHANGELOG.md             # Release notes, source of /actualizaciones and of GitHub Releases
└── CLAUDE.md                # AI assistant instructions
```

## 🔒 Security Features

- **Rate Limiting**: Upstash Redis-based rate limiting on API routes
- **CSRF Protection**: Token-based protection for state-changing operations
- **Security Headers**: Comprehensive security headers via middleware
- **Input Validation**: Zod schemas for all inputs
- **Audit Logging**: Security event logging with database persistence
- **Multi-tenant Isolation**: Strict tenant data separation
- **Row Level Security (RLS)**: PostgreSQL RLS policies enforce tenant isolation at the database level
  - Automatic tenant context setting via middleware
  - Comprehensive test suite with 10+ isolation tests
  - See `/docs/RLS_CONFIGURATION.md` for setup guide

## 💳 Subscription System

- **Trial Period**: 30-day free trial, once per clinic. The plan is chosen when the trial ends
- **Plans**: Básico ($599 MXN/mo), Profesional ($1,199 MXN/mo), Corporativo ($5,000 MXN/mo), each with an annual option
- **Billing currency**: MXN, CLP, COP or USD, fixed per clinic
- **Payment grace**: 7 days of access after a failed charge
- **Features**: Subscription-based feature gating
- **Access Control**: Middleware-enforced subscription requirements
- **Duplicate Prevention**: Automatic cancellation of duplicate subscriptions
- **Components**:
  - `FeatureGate`: Gate premium features
  - `useSubscriptionStatus()`: Client-side subscription hook
  - `SubscriptionManager`: Manage subscription and billing portal access
  - `EarlyAdopterBanner`: Marketing banner for launch discount
- **Utilities**:
  - `trial:fix`: Fix trial status for tenants with incorrect subscription state
  - `stripe:cleanup`: Remove duplicate subscriptions (keeps most recent)

## 🧪 Testing

The project includes comprehensive test coverage across all layers:

### Test Suites
| Type | Description | Command |
|------|-------------|---------|
| **Unit Tests** | Components, utilities, validation, business logic | `pnpm test:unit` |
| **Integration Tests** | API routes, database operations, server actions | `pnpm test:integration` |
| **E2E Tests** | User flows, navigation, responsive design | `pnpm test:e2e` |
| **Security Tests** | Input validation, rate limiting, auth flows | `pnpm test:security` |
| **Component Tests** | UI components in isolation | `pnpm test:components` |

### Coverage Highlights
- **Landing Page**: Unit and E2E tests for all redesigned sections
- **Dashboard**: Appointments, customers, inventory, pets, sales, settings
- **API v1**: Contract tests for appointments, customers, pets, inventory, locations, reports
- **Webhooks**: Integration + unit tests for CRUD, delivery, events, and signatures
- **API Keys**: Full component and E2E coverage
- **Subscription**: Feature gates, plan flows, upgrade/downgrade paths
- **E2E Phase 4**: Admin smoke tests, medical records, teardown flows
- **Weekly Smoke Tests**: 65+ tests for critical business flows (P0/P1)

### Running Tests
```bash
pnpm test                 # Run all unit tests
pnpm test:coverage        # Generate coverage report
pnpm test:e2e             # Run Playwright E2E tests
pnpm test:e2e:ui          # Run E2E with interactive UI
pnpm test:critical        # Run critical tests before deploy
pnpm test:all             # Run unit + integration + E2E
```

## 🚀 Deployment

### Vercel

Production is the Vercel project `vetify-prod`, deployed from `main`.

1. Configure environment variables (see `.env.example`)
2. Connect the GitHub repository to Vercel
3. Vercel uses the `vercel-build` command
4. See `docs/PRODUCTION_DEPLOYMENT_GUIDE.md` for details

### Releases

1. Bump `version` in `package.json` and add the version's section to `CHANGELOG.md`
2. Open a pull request from `development` to `main` and merge it
3. Vercel deploys `main`. The `GitHub release` workflow creates the `vX.Y.Z` tag and the GitHub Release from that changelog section
4. The `Post-deploy validation` workflow runs a read-only smoke suite against production. The rest of the checks are in `docs/POST-DEPLOY.md`

### Environment Variables

Required variables:
- `DATABASE_URL`: PostgreSQL connection string
- Kinde Auth credentials (`KINDE_*`)
- Stripe API keys (`STRIPE_*`)
- Supabase credentials (`NEXT_PUBLIC_SUPABASE_*`)
- Upstash Redis (`UPSTASH_REDIS_*`)
- Optional: Sentry-compatible DSN (GlitchTip) for error tracking

### 🔍 Troubleshooting: Database Connection

If you encounter `FATAL: Tenant or user not found` errors in Vercel:

#### ✅ Correct Supabase Connection String Format

The connection string format **varies by project** - always use the exact format from your Supabase dashboard.

**Get your connection strings from:**
1. Go to: `https://supabase.com/dashboard/project/YOUR-PROJECT-REF/settings/database`
2. Click on "Connection string" → "Connection pooling"
3. Select "Transaction pooler" mode
4. Copy the exact connection string shown

**Key requirements:**
- **Pooler host varies**: May be `aws-0-us-east-1` or `aws-1-us-east-1` (check dashboard)
- **Critical parameters**: Must include `prepared_statements=false&statement_cache_size=0`
- **Username format**: Use `postgres.PROJECT_REF` as shown in dashboard
- **Database password**: Use the database password, NOT service role JWT

**Example (format varies per project):**
```bash
# DATABASE_URL (Transaction pooler - Port 6543)
postgresql://postgres.PROJECT_REF:PASSWORD@aws-1-us-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true&prepared_statements=false&statement_cache_size=0

# DIRECT_URL (Direct connection - Port 5432)
postgresql://postgres.PROJECT_REF:PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres
```

**Why these parameters matter:**
- `prepared_statements=false`: Required for pgbouncer transaction mode
- `statement_cache_size=0`: Prevents Prisma statement caching issues
- `pgbouncer=true`: Enables connection pooling for serverless

**Pro tip:** Always copy the connection string from your Supabase dashboard rather than constructing it manually - the pooler host and format can vary between projects.

## 📚 Documentation

- **Main Guide**: `CLAUDE.md` - Comprehensive development guide
- **Deployment**: `/docs/PRODUCTION_DEPLOYMENT_GUIDE.md` - Production deployment guide
- **After a deploy**: `/docs/POST-DEPLOY.md` - Validation flow for every production deploy
- **GitBook Docs**: `/gitbook-docs/` - Detailed feature documentation
- **Database & Security**:
  - `/docs/RLS_CONFIGURATION.md` - Row Level Security setup guide
  - `/docs/RLS_SETUP_COMPLETE.md` - RLS implementation summary
  - `/docs/migration/MIGRATION_GUIDE.md` - Database migration guide

## 🤝 Contributing

1. Create a branch from `development` (`git checkout -b feat/short-description`)
2. Make your changes and add tests for new behavior
3. Run `pnpm test:critical`, `pnpm typecheck` and `pnpm lint`
4. Commit using [Conventional Commits](https://www.conventionalcommits.org/) (`feat: ...`, `fix: ...`)
5. Open a pull request against `development`. `main` only receives merges from `development`

## 📄 License

This project is proprietary software. All rights reserved.

---

**For AI Assistants**: Please refer to `CLAUDE.md` for detailed development instructions and architectural guidelines.
