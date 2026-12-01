import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

const MAX_TRAVEL_DAYS = 60;

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseLocalDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day);
  return Number.isNaN(parsed.getTime())
    || parsed.getFullYear() !== year
    || parsed.getMonth() !== month - 1
    || parsed.getDate() !== day
    ? null
    : parsed;
}

function formatDate(value: string) {
  const date = parseLocalDate(value);
  return date
    ? new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(date)
    : 'Choose a date';
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

interface DatePickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}

export function DatePicker({ id, value, onChange, error }: DatePickerProps) {
  const today = useMemo(() => startOfDay(new Date()), []);
  const lastDate = useMemo(() => {
    const date = new Date(today);
    date.setDate(date.getDate() + MAX_TRAVEL_DAYS);
    return date;
  }, [today]);
  const getActiveDate = useCallback((dateValue: string) => {
    const selected = parseLocalDate(dateValue) ?? today;
    if (selected < today) return today;
    if (selected > lastDate) return lastDate;
    return selected;
  }, [lastDate, today]);
  const [isOpen, setIsOpen] = useState(false);
  const [activeDate, setActiveDate] = useState(() => getActiveDate(value));
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const selected = getActiveDate(value);
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeDayRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const selected = getActiveDate(value);
    setActiveDate(selected);
    setVisibleMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
  }, [getActiveDate, value]);

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => activeDayRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [activeDate, isOpen, visibleMonth]);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutside(event: PointerEvent) {
      if (
        event.target instanceof Node
        && !panelRef.current?.contains(event.target)
        && !triggerRef.current?.contains(event.target)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [isOpen]);

  const calendarDays = useMemo(() => {
    const first = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - first.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + index);
      return date;
    });
  }, [visibleMonth]);

  const monthLabel = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
  }).format(visibleMonth);
  const minMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const maxMonth = new Date(lastDate.getFullYear(), lastDate.getMonth(), 1);
  const canGoBack = visibleMonth > minMonth;
  const canGoForward = visibleMonth < maxMonth;

  function moveMonth(amount: number) {
    setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + amount, 1));
  }

  function chooseDay(date: Date) {
    const key = localDateKey(date);
    onChange(key);
    setActiveDate(date);
    setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function moveActiveDay(amount: number) {
    const next = new Date(activeDate);
    next.setDate(next.getDate() + amount);
    const normalized = startOfDay(next);
    if (normalized < today || normalized > lastDate) return;
    setActiveDate(normalized);
    setVisibleMonth(new Date(normalized.getFullYear(), normalized.getMonth(), 1));
  }

  function handleDayKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const amount = moves[event.key];
    if (amount !== undefined) {
      event.preventDefault();
      moveActiveDay(amount);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    }
  }

  const selectedKey = value || localDateKey(today);

  return (
    <div className="relative min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink-secondary">
        Travel date
      </label>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={`${id}-calendar`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        onClick={() => setIsOpen((open) => !open)}
        className={cn(
          'flex h-12 w-full items-center gap-3 rounded-input border bg-surface-card px-4 text-left text-base',
          'transition-colors hover:border-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500',
          error ? 'border-status-danger-text' : 'border-surface-border',
        )}
      >
        <CalendarDays size={18} aria-hidden="true" className="shrink-0 text-ink-muted" />
        <span className={value ? 'text-ink-primary' : 'text-ink-muted'}>{formatDate(value)}</span>
      </button>
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-status-danger-text">{error}</p>}

      {isOpen && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-30 bg-ink-primary/30 sm:hidden"
            aria-label="Close calendar"
            onClick={() => setIsOpen(false)}
          />
          <div
            ref={panelRef}
            id={`${id}-calendar`}
            role="dialog"
            aria-label="Choose travel date"
            aria-modal="true"
            className="fixed inset-x-0 bottom-0 z-40 rounded-t-sheet border border-surface-border bg-surface-card p-5 shadow-e3 sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:mt-2 sm:w-[340px] sm:rounded-card"
          >
            <div className="mb-4 flex items-center justify-between">
              <button
                type="button"
                aria-label="Previous month"
                disabled={!canGoBack}
                onClick={() => moveMonth(-1)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <h2 className="text-base font-semibold text-ink-primary" aria-live="polite">{monthLabel}</h2>
              <button
                type="button"
                aria-label="Next month"
                disabled={!canGoForward}
                onClick={() => moveMonth(1)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            </div>

            <div role="grid" aria-label={monthLabel} className="grid grid-cols-7 gap-y-1">
              <div role="row" className="col-span-7 grid grid-cols-7">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                  <div key={day} role="columnheader" className="py-2 text-center text-sm font-medium text-ink-muted">
                    {day}
                  </div>
                ))}
              </div>
              {Array.from({ length: 6 }, (_, week) => (
                <div key={week} role="row" className="col-span-7 grid grid-cols-7">
                  {calendarDays.slice(week * 7, week * 7 + 7).map((date) => {
                    const key = localDateKey(date);
                    const disabled = date < today || date > lastDate;
                    const inVisibleMonth = date.getMonth() === visibleMonth.getMonth();
                    const selected = key === selectedKey;
                    const active = key === localDateKey(activeDate);
                    return (
                      <div key={key} role="gridcell" aria-selected={selected}>
                        <button
                          ref={active && inVisibleMonth ? activeDayRef : undefined}
                          type="button"
                          tabIndex={active && inVisibleMonth ? 0 : -1}
                          aria-label={new Intl.DateTimeFormat('en-IN', {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          }).format(date)}
                          aria-current={key === localDateKey(today) ? 'date' : undefined}
                          disabled={disabled || !inVisibleMonth}
                          onKeyDown={handleDayKeyDown}
                          onClick={() => chooseDay(date)}
                          className={cn(
                            'mx-auto flex h-11 w-11 items-center justify-center rounded-full font-mono text-sm',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500',
                            !inVisibleMonth && 'invisible',
                            selected
                              ? 'bg-cobalt-500 font-semibold text-ink-inverse'
                              : 'text-ink-primary hover:bg-cobalt-50',
                            disabled && !selected && 'cursor-not-allowed text-ink-muted opacity-40',
                          )}
                        >
                          {date.getDate()}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="mt-3 text-center text-sm text-ink-muted" aria-live="polite">
              {formatDate(value || localDateKey(today))} · Choose within 60 days
            </p>
            <button
              type="button"
              onClick={() => chooseDay(today)}
              className="mt-3 min-h-11 w-full rounded-input border border-surface-border text-sm font-medium text-ink-primary hover:bg-surface-muted sm:hidden"
            >
              Today
            </button>
          </div>
        </>
      )}
    </div>
  );
}
