/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { InlineMarkdown } from '@/components/changelog/InlineMarkdown';

// Refs #326
describe('InlineMarkdown', () => {
  it('renders the entry title in bold, without asterisks', () => {
    const { container } = render(
      <InlineMarkdown text="**Cambio de plan.** El plan actual se cancela hasta que el nuevo queda activo." />
    );

    expect(container.textContent).toBe(
      'Cambio de plan. El plan actual se cancela hasta que el nuevo queda activo.'
    );
    expect(screen.getByText('Cambio de plan.').tagName).toBe('STRONG');
  });

  it('renders code and links', () => {
    const { container } = render(
      <InlineMarkdown text="Ruta `/acerca` ([#193](https://github.com/Ealanisln/vetify/pull/193))" />
    );

    expect(container.textContent).toBe('Ruta /acerca (#193)');
    expect(screen.getByText('/acerca').tagName).toBe('CODE');
    const link = screen.getByRole('link', { name: '#193' });
    expect(link).toHaveAttribute('href', 'https://github.com/Ealanisln/vetify/pull/193');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
