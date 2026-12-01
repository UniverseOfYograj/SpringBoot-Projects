import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, TrainFront } from 'lucide-react';
import { Container } from '@/components/layout/Container';
import { TrainSearchForm } from '@/features/search/components/TrainSearchForm';
import { POPULAR_ROUTES, POPULAR_STATIONS } from '@/features/search/utils';
import { ROUTES } from '@/lib/constants';

function getToday() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function HomePage() {
  const navigate = useNavigate();
  const today = useMemo(getToday, []);

  function searchRoute(from: string, to: string) {
    navigate(`${ROUTES.SEARCH}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${today}`);
  }

  return (
    <div className="bg-surface-base">
      <section aria-labelledby="home-heading" className="pb-14 pt-10 sm:pb-20 sm:pt-16">
        <Container>
          <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-10">
            <header className="lg:col-span-7">
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cobalt-600">
                Thoughtful train travel
              </p>
              <h1
                id="home-heading"
                className="mt-4 max-w-[760px] font-serif text-[clamp(2.5rem,6vw,4rem)] leading-[1.06] tracking-tight text-ink-primary"
              >
                Know where you sit before you board.
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-secondary">
                Find a route, choose from the seats returned for your journey, and keep your trip details together.
              </p>

              <div className="mt-9 flex max-w-xl items-center gap-4 text-sm text-ink-muted" aria-hidden="true">
                <span className="shrink-0 font-mono uppercase tracking-wide">Your origin</span>
                <span className="route-line route-line-draw flex-1" />
                <span className="shrink-0 font-mono uppercase tracking-wide">Your destination</span>
              </div>
            </header>

            <div className="lg:col-span-5 lg:pt-4">
              <div className="rounded-card border border-surface-border bg-surface-card p-5 shadow-e2 sm:p-6">
                <div className="mb-5 flex items-center gap-3 border-b border-surface-border pb-4">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-cobalt-50 text-cobalt-600">
                    <TrainFront size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold text-ink-primary">Plan your journey</h2>
                    <p className="text-sm text-ink-muted">Choose stations and a travel date</p>
                  </div>
                </div>
                <TrainSearchForm
                  onSearch={(params) => {
                    if (params.query) {
                      navigate(`${ROUTES.SEARCH}?q=${encodeURIComponent(params.query)}&date=${encodeURIComponent(params.date)}`);
                      return;
                    }
                    navigate(
                      `${ROUTES.SEARCH}?from=${encodeURIComponent(params.from || '')}&to=${encodeURIComponent(params.to || '')}&date=${encodeURIComponent(params.date)}`,
                    );
                  }}
                  compact
                />
              </div>
            </div>
          </div>
        </Container>
      </section>

      <section aria-labelledby="popular-heading" className="border-y border-surface-border bg-surface-card py-12 sm:py-16">
        <Container>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-muted">Start somewhere familiar</p>
              <h2 id="popular-heading" className="mt-2 font-serif text-3xl text-ink-primary sm:text-4xl">
                Popular journeys
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-ink-muted">
              Search these station pairs to see the schedules returned by the timetable service.
            </p>
          </div>

          <ul className="mt-7 divide-y divide-surface-border border-y border-surface-border" role="list">
            {POPULAR_ROUTES.map((route) => {
              const from = POPULAR_STATIONS.find((station) => station.code === route.from);
              const to = POPULAR_STATIONS.find((station) => station.code === route.to);
              return (
                <li key={`${route.from}-${route.to}`}>
                  <button
                    type="button"
                    onClick={() => searchRoute(route.from, route.to)}
                    className="group flex min-h-[76px] w-full items-center justify-between gap-4 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500"
                  >
                    <span className="flex min-w-0 items-center gap-4">
                      <span className="hidden font-mono text-sm text-ink-muted sm:inline">{route.from}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-base font-medium text-ink-primary">{route.label}</span>
                        <span className="mt-1 block text-sm text-ink-muted">
                          {from?.city ?? route.from} <span aria-hidden="true">→</span> {to?.city ?? route.to}
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-cobalt-600">
                      Search
                      <ArrowRight size={17} aria-hidden="true" className="transition-transform group-hover:translate-x-1 motion-reduce:transform-none" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Container>
      </section>

      <section aria-labelledby="steps-heading" className="py-12 sm:py-16">
        <Container>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-muted">A clear way forward</p>
            <h2 id="steps-heading" className="mt-2 font-serif text-3xl text-ink-primary sm:text-4xl">
              From search to seat
            </h2>
          </div>
          <ol className="mt-8 grid gap-6 border-t border-surface-border pt-6 sm:grid-cols-3 sm:gap-8" role="list">
            {[
              ['01', 'Choose your journey', 'Search a route and date to see schedules from the configured timetable service.'],
              ['02', 'Select available seats', 'Review the journey details and choose from the seats currently offered.'],
              ['03', 'Review before payment', 'Check passenger and fare details. Test payments are identified before you continue.'],
            ].map(([number, title, detail]) => (
              <li key={number} className="max-w-sm">
                <span className="font-mono text-sm text-cobalt-600">{number}</span>
                <h3 className="mt-3 text-lg font-semibold text-ink-primary">{title}</h3>
                <p className="mt-2 text-base leading-relaxed text-ink-secondary">{detail}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>
    </div>
  );
}
