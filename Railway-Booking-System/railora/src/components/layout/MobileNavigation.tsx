import { Compass, Search, Ticket, UserRound } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { ROUTES } from '@/lib/constants';

export default function MobileNavigation() {
  const { pathname } = useLocation();
  const { state } = useAuth();
  const accountHref = state.status === 'authenticated' ? ROUTES.BOOKINGS : ROUTES.LOGIN;
  const links = [
    { label: 'Search', href: ROUTES.SEARCH, icon: Search },
    { label: 'Trips', href: ROUTES.BOOKINGS, icon: Ticket },
    { label: 'PNR', href: ROUTES.PNR, icon: Compass },
    { label: 'Account', href: accountHref, icon: UserRound },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-surface-border bg-surface-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
    >
      <ul className="mx-auto grid h-14 max-w-[600px] grid-cols-4" role="list">
        {links.map(({ label, href, icon: Icon }) => {
          const active = pathname === href
            || (label === 'Trips' && pathname === ROUTES.BOOKINGS)
            || (label === 'Account' && state.status === 'authenticated' && pathname === ROUTES.BOOKINGS);
          return (
            <li key={label}>
              <NavLink
                to={href}
                aria-current={active ? 'page' : undefined}
                className={`flex h-full flex-col items-center justify-center gap-1 text-xs font-medium focus-visible:ring-2 focus-visible:ring-cobalt-500 ${
                  active ? 'text-cobalt-600' : 'text-ink-muted'
                }`}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
