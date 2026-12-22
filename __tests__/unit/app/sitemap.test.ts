/**
 * @jest-environment node
 */
const mockFindMany = jest.fn();

jest.mock('@/lib/prisma', () => ({
  prisma: { tenant: { findMany: (...args: unknown[]) => mockFindMany(...args) } },
}));

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));

import sitemap from '@/app/sitemap';

// Refs #328
describe('sitemap.xml', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.VERCEL_URL;
    mockFindMany.mockResolvedValue([
      { slug: 'clinica-demo', publicBookingEnabled: true, updatedAt: new Date('2026-12-01') },
    ]);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it.each(['https://vetify.pro', 'https://vetify.pro/', 'https://www.vetify.pro'])(
    'lists every URL on the www host when the base URL is %s',
    async (baseUrl) => {
      process.env.NEXT_PUBLIC_BASE_URL = baseUrl;

      const entries = await sitemap();

      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.url).toMatch(/^https:\/\/www\.vetify\.pro(\/|$)/);
        for (const alternate of Object.values(entry.alternates?.languages ?? {})) {
          expect(alternate).toMatch(/^https:\/\/www\.vetify\.pro(\/|$)/);
        }
      }
      expect(entries.map((e) => e.url)).toContain('https://www.vetify.pro/clinica-demo/agendar');
    }
  );

  it('lists the public pages, including /acerca, /actualizaciones and /privacidad', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://www.vetify.pro';

    const urls = (await sitemap()).map((e) => e.url);

    for (const path of ['', '/precios', '/funcionalidades', '/contacto', '/acerca', '/actualizaciones', '/privacidad']) {
      expect(urls).toContain(`https://www.vetify.pro${path}`);
    }
  });

  it('does not list a page that does not exist', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://www.vetify.pro';

    const urls = (await sitemap()).map((e) => e.url);

    expect(urls).not.toContain('https://www.vetify.pro/blog');
  });

  it('keeps a non-production base URL as is', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'http://localhost:3000';

    const urls = (await sitemap()).map((e) => e.url);

    expect(urls).toContain('http://localhost:3000/precios');
  });
});
