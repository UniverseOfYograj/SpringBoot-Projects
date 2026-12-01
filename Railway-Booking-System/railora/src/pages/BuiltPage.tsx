import { Link } from 'react-router-dom';
import { ArrowRight, Database, LockKeyhole, Train, WalletCards } from 'lucide-react';
import { Container } from '@/components/layout/Container';
import { ROUTES } from '@/lib/constants';

const SYSTEMS = [
  {
    icon: Train,
    title: 'Timetable search',
    detail: 'Route searches use the configured timetable API. The interface does not invent train results or availability.',
  },
  {
    icon: LockKeyhole,
    title: 'Seat holds',
    detail: 'Seat selection requests a time-limited hold from the booking service before passenger details are submitted.',
  },
  {
    icon: WalletCards,
    title: 'Payment paths',
    detail: 'The application supports a configured payment gateway and a separate simulated test-payment path.',
  },
  {
    icon: Database,
    title: 'Booking records',
    detail: 'Bookings, payment outcomes and journey data are managed by the backend service and its configured database.',
  },
] as const;

export default function BuiltPage() {
  return (
    <Container as="section" className="py-12 sm:py-16">
      <header className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cobalt-600">Behind the journey</p>
        <h1 className="mt-3 font-serif text-4xl leading-tight text-ink-primary sm:text-5xl">
          How Railora is built
        </h1>
        <p className="mt-5 text-lg leading-relaxed text-ink-secondary">
          Railora is an independent railway reservation demo. Its booking flow connects
          the interface to backend search, seat-hold, fare and payment APIs.
        </p>
      </header>

      <section aria-label="Railora architecture" className="mt-10 divide-y divide-surface-border border-y border-surface-border">
        {SYSTEMS.map(({ icon: Icon, title, detail }) => (
          <article key={title} className="grid gap-3 py-6 sm:grid-cols-[220px_1fr] sm:items-start">
            <h2 className="flex items-center gap-3 text-base font-semibold text-ink-primary">
              <Icon size={19} aria-hidden="true" className="shrink-0 text-cobalt-500" />
              {title}
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-ink-secondary">{detail}</p>
          </article>
        ))}
      </section>

      <p className="mt-8 max-w-3xl text-sm leading-relaxed text-ink-muted">
        Timetable and availability information is limited to data returned by the configured service.
        A simulated payment is a test interaction and does not transfer money.
      </p>
      <Link
        to={ROUTES.SEARCH}
        className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-input bg-cobalt-500 px-4 text-sm font-semibold text-ink-inverse transition-colors hover:bg-cobalt-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500 focus-visible:ring-offset-2"
      >
        Search train routes
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
    </Container>
  );
}
