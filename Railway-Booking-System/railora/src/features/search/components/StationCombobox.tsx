import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { MapPin, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { searchStations } from '../api';
import type { StationOption } from '../utils';

export interface RouteSuggestion {
  from: string;
  to: string;
  label: string;
  kind: 'recent' | 'popular';
}

interface StationComboboxProps {
  id: string;
  label: string;
  value: string;
  stations: readonly StationOption[];
  routes: readonly RouteSuggestion[];
  onChange: (value: string) => void;
  onSelectRoute: (from: string, to: string) => void;
  error?: string;
  placeholder?: string;
}

type Suggestion =
  | { kind: 'station'; station: StationOption }
  | { kind: 'route'; route: RouteSuggestion };

export function StationCombobox({
  id,
  label,
  value,
  stations,
  routes,
  onChange,
  onSelectRoute,
  error,
  placeholder = 'City, station or code',
}: StationComboboxProps) {
  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const errorId = `${generatedId}-error`;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [remoteStations, setRemoteStations] = useState<StationOption[]>([]);

  useEffect(() => {
    if (!isEditing) setQuery(value);
  }, [isEditing, value]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen || trimmed.length < 2) {
      setRemoteStations([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchStations(trimmed, controller.signal)
        .then((results) => {
          setRemoteStations(results);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setRemoteStations([]);
          }
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, query]);

  const allStations = useMemo(() => {
    const merged = new Map<string, StationOption>();
    for (const station of remoteStations) {
      merged.set(station.code, station);
    }
    for (const station of stations) {
      if (!merged.has(station.code)) {
        merged.set(station.code, station);
      }
    }
    return Array.from(merged.values());
  }, [remoteStations, stations]);

  const selectedStation = allStations.find((station) => station.code === value.toUpperCase());
  const suggestions = useMemo<Suggestion[]>(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const stationMatches = allStations
      .filter((station) => !normalized
        || station.code.toLocaleLowerCase().startsWith(normalized)
        || station.name.toLocaleLowerCase().includes(normalized)
        || station.city.toLocaleLowerCase().includes(normalized))
      .slice(0, normalized ? 6 : 3)
      .map((station): Suggestion => ({ kind: 'station', station }));
    const routeMatches = routes
      .filter((route) => !normalized
        || route.label.toLocaleLowerCase().includes(normalized)
        || route.from.toLocaleLowerCase().startsWith(normalized)
        || route.to.toLocaleLowerCase().startsWith(normalized))
      .slice(0, normalized ? 2 : 3)
      .map((route): Suggestion => ({ kind: 'route', route }));
    return [...routeMatches, ...stationMatches].slice(0, 6);
  }, [allStations, query, routes]);

  function closeSuggestions() {
    setIsOpen(false);
    setIsEditing(false);
    setActiveIndex(-1);
    setQuery(value);
  }

  function chooseSuggestion(suggestion: Suggestion) {
    if (suggestion.kind === 'route') {
      onSelectRoute(suggestion.route.from, suggestion.route.to);
      setIsOpen(false);
      setIsEditing(false);
      return;
    }

    onChange(suggestion.station.code);
    setQuery(suggestion.station.code);
    setIsOpen(false);
    setIsEditing(false);
    inputRef.current?.blur();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) setIsOpen(true);
      if (suggestions.length > 0) {
        setActiveIndex((index) => event.key === 'ArrowDown'
          ? (index + 1) % suggestions.length
          : (index <= 0 ? suggestions.length - 1 : index - 1));
      }
      return;
    }

    if (event.key === 'Enter' && isOpen && activeIndex >= 0) {
      event.preventDefault();
      const suggestion = suggestions[activeIndex];
      if (suggestion) chooseSuggestion(suggestion);
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeSuggestions();
    }
  }

  function handleFocus() {
    setIsEditing(true);
    setQuery(value);
    setIsOpen(true);
  }

  function handleChange(nextValue: string) {
    const normalized = nextValue.toLocaleUpperCase();
    onChange(normalized);
    setQuery(normalized);
    setActiveIndex(-1);
    setIsOpen(true);
    setIsEditing(true);
  }

  return (
    <div ref={wrapperRef} className="relative min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink-secondary">
        {label}
      </label>
      <div className="relative">
        <MapPin
          size={18}
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          type="text"
          value={isEditing ? query : selectedStation ? `${selectedStation.name} · ${selectedStation.code}` : value}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeIndex >= 0 ? `${generatedId}-option-${activeIndex}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onFocus={handleFocus}
          onBlur={(event) => {
            const nextTarget = event.relatedTarget;
            if (!(nextTarget instanceof Node) || !wrapperRef.current?.contains(nextTarget)) {
              closeSuggestions();
            }
          }}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className={cn(
            'h-12 w-full rounded-input border bg-surface-card pl-11 pr-4 text-base text-ink-primary',
            'placeholder:text-ink-muted transition-colors duration-150',
            'focus-visible:border-cobalt-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500',
            error ? 'border-status-danger-text' : 'border-surface-border hover:border-ink-muted',
          )}
        />
      </div>
      {error && <p id={errorId} role="alert" className="mt-1.5 text-sm text-status-danger-text">{error}</p>}

      {isOpen && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-20 cursor-default bg-transparent sm:hidden"
            aria-label="Close station suggestions"
            onClick={closeSuggestions}
          />
          <ul
            id={listboxId}
            role="listbox"
            aria-label={`${label} suggestions`}
            className="absolute left-0 right-0 z-30 mt-2 max-h-[min(60vh,420px)] overflow-y-auto rounded-card border border-surface-border bg-surface-card p-2 shadow-e3"
          >
            {suggestions.length === 0 ? (
              <li role="presentation" className="px-3 py-3 text-sm text-ink-muted">
                No popular matches. You can enter a station code directly.
              </li>
            ) : suggestions.map((suggestion, index) => (
              <li
                id={`${generatedId}-option-${index}`}
                key={suggestion.kind === 'station'
                  ? `station-${suggestion.station.code}`
                  : `route-${suggestion.route.kind}-${suggestion.route.from}-${suggestion.route.to}`}
                role="option"
                aria-selected={activeIndex === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseSuggestion(suggestion)}
                className={cn(
                  'flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2',
                  'transition-colors hover:bg-cobalt-50',
                  activeIndex === index && 'bg-cobalt-50',
                )}
              >
                {suggestion.kind === 'station' ? (
                  <>
                    <span className="min-w-0">
                      <span className="block truncate text-base font-medium text-ink-primary">{suggestion.station.name}</span>
                      <span className="block text-sm text-ink-muted">{suggestion.station.city}</span>
                    </span>
                    <span className="shrink-0 rounded-chip bg-sunken px-2 py-1 font-mono text-sm font-medium text-brand-navy">
                      {suggestion.station.code}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="min-w-0">
                      <span className="block truncate text-base font-medium text-ink-primary">{suggestion.route.label}</span>
                      <span className="block text-sm text-ink-muted">
                        {suggestion.route.from} <span aria-hidden="true">→</span> {suggestion.route.to}
                        {suggestion.route.kind === 'recent' ? ' · Recent' : ' · Popular'}
                      </span>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-cobalt-500" />
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
