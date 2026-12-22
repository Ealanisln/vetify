/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { Footer } from '@/components/footer';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// Routes that exist under src/app for the landing footer.
const EXISTING_ROUTES = ['/funcionalidades', '/precios', '/actualizaciones', '/acerca', '/contacto', '/privacidad'];

describe('Landing Footer', () => {
  // Refs #325: the footer linked to /blog, which does not exist (404).
  it('does not link to the blog while there is none', () => {
    render(<Footer />);

    expect(screen.queryByRole('link', { name: 'Blog' })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/blog"]')).toBeNull();
  });

  it('only links to internal pages that exist', () => {
    render(<Footer />);

    const internalHrefs = Array.from(document.querySelectorAll('a'))
      .map((a) => a.getAttribute('href') || '')
      .filter((href) => href.startsWith('/'));

    expect(internalHrefs.sort()).toEqual([...EXISTING_ROUTES].sort());
  });
});
