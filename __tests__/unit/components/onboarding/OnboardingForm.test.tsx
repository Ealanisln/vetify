/**
 * @jest-environment jsdom
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OnboardingForm } from '@/components/onboarding/OnboardingForm';
import type { UserWithTenant } from '@/types';
import { trackCompleteRegistration, trackStartTrial } from '@/lib/analytics/meta-events';

const mockPush = jest.fn();
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/lib/analytics/meta-events', () => ({
  trackCompleteRegistration: jest.fn(),
  trackStartTrial: jest.fn(),
}));
const mockHardNavigate = jest.fn();
jest.mock('@/lib/navigation/hard-navigate', () => ({
  hardNavigate: (url: string) => mockHardNavigate(url),
}));
let resolvePixelEvents: (result: string) => void = () => {};
const mockWatchPixelEvents = jest.fn(
  () => new Promise<string>((resolve) => { resolvePixelEvents = resolve; })
);
jest.mock('@/lib/analytics/meta-pixel', () => ({
  watchPixelEvents: (...args: unknown[]) => mockWatchPixelEvents(...(args as [])),
}));
jest.mock('@/app/onboarding/steps/ClinicInfo', () => ({
  ClinicInfo: ({ onSubmit }: { onSubmit: (data: unknown) => void }) => (
    <button
      type="button"
      onClick={() => onSubmit({ clinicName: 'Vet Test', slug: 'vet-test', countryCode: 'MX' })}
    >
      Empezar gratis
    </button>
  ),
}));

const user = { id: 'user-1', email: 'vet@example.com', name: 'Vet' } as unknown as UserWithTenant;

describe('OnboardingForm redirect', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // #300 follow-up: the dashboard must be a new document (no Meta Pixel in
  // memory), reached only after the conversion events left the browser.
  it('sends the new tenant to the dashboard with a full navigation and the welcome flag', async () => {
    render(<OnboardingForm user={user} />);

    fireEvent.click(screen.getByRole('button', { name: 'Empezar gratis' }));

    await waitFor(() => expect(trackStartTrial).toHaveBeenCalled());
    resolvePixelEvents('sent');

    await waitFor(() => {
      expect(mockHardNavigate).toHaveBeenCalledWith('/dashboard?welcome=1');
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('starts watching for the events before firing them and waits for them before leaving', async () => {
    render(<OnboardingForm user={user} />);

    fireEvent.click(screen.getByRole('button', { name: 'Empezar gratis' }));

    await waitFor(() => expect(trackStartTrial).toHaveBeenCalled());
    expect(trackCompleteRegistration).toHaveBeenCalled();
    expect(mockWatchPixelEvents).toHaveBeenCalledWith(['CompleteRegistration', 'StartTrial']);
    expect(mockWatchPixelEvents.mock.invocationCallOrder[0]).toBeLessThan(
      (trackCompleteRegistration as jest.Mock).mock.invocationCallOrder[0]
    );

    // Events fired, requests still in flight: the page must not leave yet
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockHardNavigate).not.toHaveBeenCalled();

    resolvePixelEvents('sent');
    await waitFor(() => expect(mockHardNavigate).toHaveBeenCalledTimes(1));
  });

  it('still leaves for the dashboard when tracking throws', async () => {
    (trackCompleteRegistration as jest.Mock).mockImplementationOnce(() => {
      throw new Error('pixel exploded');
    });
    jest.spyOn(console, 'error').mockImplementation(() => {});

    render(<OnboardingForm user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'Empezar gratis' }));

    await waitFor(() => expect(mockWatchPixelEvents).toHaveBeenCalled());
    resolvePixelEvents('timeout');

    await waitFor(() => {
      expect(mockHardNavigate).toHaveBeenCalledWith('/dashboard?welcome=1');
    });
  });

  it('sends an already-onboarded user to the plain dashboard with a full navigation', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ message: 'El usuario ya tiene una clínica' }),
    }) as unknown as typeof fetch;

    render(<OnboardingForm user={user} />);

    fireEvent.click(screen.getByRole('button', { name: 'Empezar gratis' }));

    await waitFor(() => {
      expect(mockHardNavigate).toHaveBeenCalledWith('/dashboard');
    });
    expect(mockPush).not.toHaveBeenCalled();
  });
});
