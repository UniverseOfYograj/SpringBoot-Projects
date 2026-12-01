import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Header from '@/components/layout/Header';
import { AuthProvider } from '@/features/auth/AuthContext';
import { ThemeProvider } from '@/components/ui/ThemeProvider';

vi.mock('@/features/auth/api', () => ({
  authApi: {
    getCurrentUser: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
    refresh: vi.fn().mockRejectedValue({ response: { status: 401, data: { message: 'Refresh token is required' } } }),
    register: vi.fn(),
  },
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ThemeProvider>
          <AuthProvider>{ui}</AuthProvider>
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Header', () => {
  it('renders the Railora wordmark', () => {
    renderWithProviders(<Header />);
    expect(screen.getByRole('banner')).toBeDefined();
    const logoLink = screen.getByRole('link', { name: /railora — go to homepage/i });
    expect(logoLink).toBeDefined();
  });

  it('renders primary navigation links', () => {
    renderWithProviders(<Header />);
    expect(screen.getByRole('link', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Trips' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'PNR' })).toBeInTheDocument();
  });

  it('has a visible header landmark', () => {
    renderWithProviders(<Header />);
    expect(screen.getByRole('banner')).toBeDefined();
  });
});

describe('utility functions', () => {
  it('cn joins class strings correctly', async () => {
    const { cn } = await import('@/lib/utils');
    expect(cn('a', 'b')).toBe('a b');
    expect(cn('a', false, undefined, 'c')).toBe('a c');
    expect(cn()).toBe('');
  });

  it('formatTime trims to HH:MM', async () => {
    const { formatTime } = await import('@/lib/utils');
    expect(formatTime('08:30:00')).toBe('08:30');
    expect(formatTime(null)).toBe('—');
    expect(formatTime(undefined)).toBe('—');
  });

  it('formatCurrency formats INR correctly', async () => {
    const { formatCurrency } = await import('@/lib/utils');
    expect(formatCurrency(500)).toMatch(/₹|INR/);
    expect(formatCurrency(null)).toBe('—');
  });
});
