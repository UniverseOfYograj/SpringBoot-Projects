import { Link, NavLink, useLocation } from 'react-router-dom';
import { Moon, Sun, TrainFront, UserRound } from 'lucide-react';
import { Container } from './Container';
import { useTheme } from '@/components/ui/ThemeProvider';
import { useAuth } from '@/features/auth/AuthContext';
import { ROUTES } from '@/lib/constants';

const NAV_LINKS = [
  { label: 'Search', href: ROUTES.SEARCH },
  { label: 'Trips', href: ROUTES.BOOKINGS },
  { label: 'PNR', href: ROUTES.PNR },
] as const;

function isActiveRoute(pathname: string, href: string) {
  if (href === ROUTES.PNR) return pathname === ROUTES.PNR;
  if (href === ROUTES.BOOKINGS) return pathname === ROUTES.BOOKINGS;
  return pathname === href;
}

export default function Header() {
  const { pathname } = useLocation();
  const { state: authState, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const accountHref = authState.status === 'authenticated' ? ROUTES.BOOKINGS : ROUTES.LOGIN;

  return (
    <header className="sticky top-0 z-40 border-b border-surface-border bg-surface-base/95 backdrop-blur-sm" role="banner">
      <Container>
        <div className="flex h-14 items-center justify-between gap-4 sm:h-16">
          <Link
            to={ROUTES.HOME}
            className="inline-flex min-h-11 items-center gap-2 rounded-md text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500"
            aria-label="Railora — go to homepage"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-cobalt-600 text-white">
              <TrainFront size={18} aria-hidden="true" />
            </span>
            <span className="font-serif text-2xl leading-none">Railora</span>
          </Link>

          <nav className="hidden items-center gap-7 md:flex" aria-label="Primary navigation">
            {NAV_LINKS.map(({ label, href }) => {
              const active = isActiveRoute(pathname, href);
              return (
                <NavLink
                  key={href}
                  to={href}
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'inline-flex min-h-11 items-center border-b-2 px-1 text-sm font-medium transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500',
                    active
                      ? 'border-cobalt-500 text-ink-primary'
                      : 'border-transparent text-ink-secondary hover:text-ink-primary',
                  ].join(' ')}
                >
                  {label}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              className="flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500"
            >
              {theme === 'light'
                ? <Moon size={18} aria-hidden="true" />
                : <Sun size={18} aria-hidden="true" />}
            </button>

            {authState.status === 'authenticated' && (
              <button
                type="button"
                onClick={() => void logout()}
                className="min-h-11 rounded-md px-2 text-xs font-medium text-ink-secondary hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500 md:hidden"
              >
                Sign out
              </button>
            )}
            {authState.status === 'loading' ? (
              <span role="status" className="hidden text-sm text-ink-muted md:inline">
                {authState.isSlowWakeUp ? 'Restoring session / Waking server…' : 'Checking account…'}
              </span>
            ) : authState.status === 'authenticated' ? (
              <div className="hidden items-center gap-3 md:flex">
                <span className="max-w-40 truncate text-sm text-ink-secondary">{authState.user.fullName}</span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="min-h-11 rounded-md px-2 text-sm font-medium text-ink-secondary hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="hidden items-center gap-3 md:flex">
                <Link
                  to={ROUTES.LOGIN}
                  className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-ink-secondary hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500"
                >
                  Sign in
                </Link>
                <Link to={ROUTES.REGISTER}>
                  <span className="inline-flex min-h-11 items-center rounded-input bg-cobalt-500 px-3 text-xs font-medium text-ink-inverse shadow-e1 transition-colors hover:bg-cobalt-600">
                    Get started
                  </span>
                </Link>
              </div>
            )}

            <Link
              to={accountHref}
              aria-label="Account"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-surface-border bg-surface-card text-ink-secondary hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500 md:hidden"
            >
              {authState.status === 'authenticated'
                ? <span className="font-mono text-sm font-semibold">{authState.user.fullName.charAt(0).toUpperCase()}</span>
                : <UserRound size={18} aria-hidden="true" />}
            </Link>
          </div>
        </div>
      </Container>
    </header>
  );
}
