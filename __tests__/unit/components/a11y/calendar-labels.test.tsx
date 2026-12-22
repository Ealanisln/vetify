/**
 * @jest-environment jsdom
 *
 * Refs #309: the date picker announced "Go to the Previous Month" and
 * "Today, Monday, December 21st, 2026". The shared component now sets the
 * Spanish locale and labels, so no screen has to pass them.
 */
import { render, screen } from '@testing-library/react';
import { Calendar } from '@/components/ui/calendar';

const today = new Date(2026, 11, 21);

describe('Calendar accessible names (#309)', () => {
  it('names the month navigation in Spanish without any prop from the screen', () => {
    render(<Calendar mode="single" month={today} today={today} />);

    expect(screen.getByRole('button', { name: 'Ir al mes anterior' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ir al mes siguiente' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Go to the/ })).not.toBeInTheDocument();
  });

  it('names the days, today and the selected day in Spanish', () => {
    render(<Calendar mode="single" month={today} today={today} selected={new Date(2026, 11, 24)} />);

    expect(screen.getByRole('button', { name: 'Hoy, lunes, 21 de diciembre de 2026' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'jueves, 24 de diciembre de 2026, seleccionado' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Today|selected|December/ })).not.toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'diciembre 2026' })).toBeInTheDocument();
  });

  it('names the month and year dropdowns in Spanish', () => {
    render(
      <Calendar
        mode="single"
        month={today}
        today={today}
        captionLayout="dropdown"
        startMonth={new Date(2025, 0)}
        endMonth={new Date(2027, 11)}
      />
    );

    expect(screen.getByRole('combobox', { name: 'Elegir el mes' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Elegir el año' })).toBeInTheDocument();
  });

  it('lets a screen override a label', () => {
    render(<Calendar mode="single" month={today} today={today} labels={{ labelNext: () => 'Siguiente' }} />);

    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ir al mes anterior' })).toBeInTheDocument();
  });
});
