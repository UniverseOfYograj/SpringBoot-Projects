import type { ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, RefreshCw, User } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { HighSpeedTrainLoader } from '@/components/ui/HighSpeedTrainLoader';
import { ROUTES } from '@/lib/constants';
import { useAuth } from './AuthContext';

export interface ProtectedSessionGateProps {
  children: ReactNode;
  mode?: 'prompt' | 'redirect';
  title?: string;
  description?: string;
  redirectPath?: string;
}

/**
 * UX-only session boundary for protected UI surfaces.
 *
 * Security enforcement always resides on the backend (`JwtAuthenticationFilter` and
 * `@PreAuthorize` authorization checks); this component improves navigation and
 * cold-start session hydration ergonomics without acting as a security boundary.
 */
export function ProtectedSessionGate({
  children,
  mode = 'prompt',
  title = 'Sign in to continue',
  description = 'Sign in to access your Railora account details and bookings.',
  redirectPath,
}: ProtectedSessionGateProps) {
  const { state: authState, retrySession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const targetRedirect = redirectPath ?? `${location.pathname}${location.search}`;
  const loginUrl = `${ROUTES.LOGIN}?redirect=${encodeURIComponent(targetRedirect)}`;
  const registerUrl = `${ROUTES.REGISTER}?redirect=${encodeURIComponent(targetRedirect)}`;

  if (authState.status === 'loading') {
    const loadingMessage = authState.isSlowWakeUp
      ? 'Restoring session / Waking server…'
      : 'Checking account…';

    return (
      <div className="py-8" role="status" aria-live="polite">
        <HighSpeedTrainLoader message={loadingMessage} compact />
        <span className="sr-only">{loadingMessage}</span>
      </div>
    );
  }

  if (authState.status === 'error') {
    return (
      <div
        role="alert"
        className="mt-8 rounded-2xl border border-status-warning-border bg-surface-card p-8 sm:p-10 text-center shadow-card"
      >
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-status-warning-bg text-status-warning-text">
          <AlertCircle size={28} aria-hidden="true" />
        </div>
        <h2 className="text-xl sm:text-2xl font-bold text-ink-primary">
          Unable to verify session
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-ink-muted">
          {authState.message}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {authState.canRetry && (
            <Button variant="accent" size="lg" onClick={() => void retrySession()}>
              <RefreshCw size={16} />
              Retry
            </Button>
          )}
          <Button variant="secondary" size="lg" onClick={() => navigate(loginUrl)}>
            Sign In
            <ArrowRight size={16} />
          </Button>
        </div>
      </div>
    );
  }

  if (authState.status === 'unauthenticated') {
    if (mode === 'redirect') {
      return (
        <Navigate
          to={loginUrl}
          replace
          state={{ from: targetRedirect, notice: authState.notice }}
        />
      );
    }

    return (
      <div className="mt-8 rounded-2xl border border-surface-border bg-surface-card p-8 sm:p-12 text-center shadow-card">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-cobalt-50 text-cobalt-500 mb-4 shadow-sm">
          <User size={28} />
        </div>
        <h2 className="text-2xl sm:text-3xl font-bold text-ink-primary">{title}</h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-ink-muted">
          {authState.notice || description}
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Button variant="accent" size="lg" onClick={() => navigate(loginUrl)}>
            Sign In
            <ArrowRight size={16} />
          </Button>
          <Button variant="secondary" size="lg" onClick={() => navigate(registerUrl)}>
            Create Account
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function ProtectedRoute({
  children,
  redirectPath,
}: {
  children: ReactNode;
  redirectPath?: string;
}) {
  return (
    <ProtectedSessionGate mode="redirect" redirectPath={redirectPath}>
      {children}
    </ProtectedSessionGate>
  );
}
