import { Github, TrainFront } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Container } from './Container';
import { ROUTES } from '@/lib/constants';

const CURRENT_YEAR = new Date().getFullYear();

export default function Footer() {
  return (
    <footer className="border-t border-surface-border bg-surface-card" role="contentinfo">
      <Container className="py-10 sm:py-12">
        <div className="grid gap-8 sm:grid-cols-3">
          <div>
            <Link
              to={ROUTES.HOME}
              className="inline-flex min-h-11 items-center gap-2 rounded-md text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500"
              aria-label="Railora — return to homepage"
            >
              <TrainFront size={19} aria-hidden="true" className="text-cobalt-600" />
              <span className="font-serif text-xl">Railora</span>
            </Link>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
              An independent railway reservation demo. Timetable and availability information
              is shown as returned by the configured service.
            </p>
          </div>

          <nav aria-label="Platform links">
            <h2 className="text-sm font-semibold text-ink-primary">Your journey</h2>
            <ul className="mt-3 space-y-2 text-sm text-ink-secondary" role="list">
              <li><Link className="hover:text-cobalt-600" to={ROUTES.SEARCH}>Train search</Link></li>
              <li><Link className="hover:text-cobalt-600" to={ROUTES.BOOKINGS}>Trips</Link></li>
              <li><Link className="hover:text-cobalt-600" to={ROUTES.PNR}>PNR enquiry</Link></li>
            </ul>
          </nav>

          <nav aria-label="About Railora">
            <h2 className="text-sm font-semibold text-ink-primary">About</h2>
            <ul className="mt-3 space-y-2 text-sm text-ink-secondary" role="list">
              <li><Link className="hover:text-cobalt-600" to={ROUTES.BUILT}>How Railora is built</Link></li>
              <li>
                <a
                  href="https://github.com/UniverseOfYograj/SpringBoot-Projects"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 hover:text-cobalt-600 focus-visible:ring-2 focus-visible:ring-cobalt-500"
                >
                  <Github size={16} aria-hidden="true" />
                  Source repository
                </a>
              </li>
            </ul>
          </nav>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-surface-border pt-5 text-sm text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <span>
            © {CURRENT_YEAR} Railora · Full-stack (Frontend &amp; Backend) by{' '}
            <a
              href="https://yograj-tripathi.pages.dev"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-ink-primary underline underline-offset-2 hover:text-cobalt-600 focus-visible:ring-2 focus-visible:ring-cobalt-500"
            >
              Yograj Tripathi
            </a>
          </span>
          <span>Independent demo · Simulated payment is a test mode, not a money transfer.</span>
        </div>
      </Container>
    </footer>
  );
}
