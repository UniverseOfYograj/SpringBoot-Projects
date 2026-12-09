import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { bookingApi } from '@/features/booking/api';
import type { JourneyDTO, JourneyStopDTO } from '@/features/booking/types';
import type { TrainSearchResponseDTO } from '@/features/search/types';
import { formatTimeString } from '@/features/search/utils';
import { staggerContainerVariants, staggerItemVariants } from '@/lib/motion';

export interface RouteTimelineModalProps {
  isOpen: boolean;
  onClose: () => void;
  train: TrainSearchResponseDTO;
  journey?: JourneyDTO | null;
  travelDate?: string;
}

/**
 * Route & Intermediate Stops Modal
 * Displays complete route timeline, station sequence, arrival/departure times,
 * and highlights origin & destination stations.
 */
export function RouteTimelineModal({
  isOpen,
  onClose,
  train,
  journey,
  travelDate,
}: RouteTimelineModalProps) {
  const [stops, setStops] = useState<JourneyStopDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setStops([]);
      setError(null);
      return;
    }

    let active = true;
    async function loadStops() {
      setLoading(true);
      setError(null);
      try {
        let journeyId = journey?.journeyId;
        if (!journeyId) {
          const journeys = await bookingApi.getJourneys({
            trainId: train.trainId,
            date: travelDate,
          });
          if (journeys.length > 0) {
            journeyId = journeys[0].journeyId;
          }
        }

        if (!journeyId) {
          setError('No scheduled intermediate stop timetable available for this service.');
          setLoading(false);
          return;
        }

        const data = await bookingApi.getJourneyStops(journeyId);
        if (active) {
          // Sort by stopSequence ascending
          const sorted = [...data].sort((a, b) => a.stopSequence - b.stopSequence);
          setStops(sorted);
        }
      } catch {
        if (active) {
          setError('Unable to load route stops right now. Please check your connection.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadStops();

    return () => {
      active = false;
    };
  }, [isOpen, journey, train.trainId, travelDate]);

  const originCode = train.fromStationCode.toUpperCase();
  const destinationCode = train.toStationCode.toUpperCase();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="2xl"
      title={
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs px-2.5 py-1 rounded-md bg-navy-700 text-white font-bold tracking-wider">
            {train.trainNumber}
          </span>
          <span className="text-base font-bold text-ink-primary">{train.trainName} — Route &amp; Stops</span>
        </div>
      }
      description={`Scheduled service between ${train.fromStationName} (${train.fromStationCode}) and ${train.toStationName} (${train.toStationCode})`}
    >
      <div className="space-y-4">
        {loading && (
          <div className="py-12 text-center" aria-live="polite">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-cobalt-500 border-t-transparent" />
            <p className="mt-3 text-xs text-ink-muted font-medium">Loading scheduled route stops…</p>
          </div>
        )}

        {error && !loading && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 flex items-start gap-2.5">
            <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-900">Stop Schedule Notice</p>
              <p className="mt-0.5 text-rose-700">{error}</p>
            </div>
          </div>
        )}

        {!loading && !error && stops.length > 0 && (
          <div className="space-y-4">
            {/* Quick summary strip */}
            <div className="flex items-center justify-between text-xs font-semibold px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-slate-600">Total Route Stops: <strong className="text-navy-900">{stops.length}</strong></span>
              {travelDate && <span className="text-slate-500 font-mono">Date: {travelDate}</span>}
            </div>

            {/* Timeline List with Progressive Reveal */}
            <motion.div
              variants={staggerContainerVariants}
              initial="hidden"
              animate="visible"
              className="relative border-l-2 border-cobalt-500/30 ml-4 pl-4 space-y-4 max-h-[50vh] overflow-y-auto pr-2"
            >
              {stops.map((stop, idx) => {
                const isOrigin = stop.stationCode.toUpperCase() === originCode;
                const isDest = stop.stationCode.toUpperCase() === destinationCode;
                const isSegmentStop = isOrigin || isDest;

                return (
                  <motion.div
                    key={stop.journeyStopId || idx}
                    variants={staggerItemVariants}
                    className="relative group"
                  >
                    {/* Node Dot */}
                    <div
                      className={`absolute -left-[23px] top-1.5 h-3.5 w-3.5 rounded-full border-2 transition-colors ${
                        isSegmentStop
                          ? 'border-cobalt-500 bg-cobalt-500 shadow-[0_0_8px_rgba(20,184,166,0.5)]'
                          : 'border-slate-300 dark:border-slate-600 bg-surface group-hover:border-cobalt-400'
                      }`}
                      aria-hidden="true"
                    />

                    <div
                      className={`rounded-xl p-3 border transition-all ${
                        isSegmentStop
                          ? 'border-cobalt-300 bg-cobalt-50/50 shadow-e1'
                          : 'border-surface-border/60 bg-surface hover:border-surface-border'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-navy-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            #{stop.stopSequence}
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-ink-primary">
                            {stop.stationName}
                          </span>
                          <span className="font-mono text-xs font-bold text-cobalt-600">
                            ({stop.stationCode})
                          </span>
                          {isOrigin && (
                            <span className="text-xs font-extrabold uppercase px-1.5 py-1 rounded bg-cobalt-500 text-ink-inverse">
                              Boarding
                            </span>
                          )}
                          {isDest && (
                            <span className="text-xs font-extrabold uppercase px-1.5 py-1 rounded bg-navy-700 text-white">
                              Alighting
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-1 flex items-center gap-4 text-xs text-ink-secondary">
                        <span className="flex items-center gap-1 font-mono">
                          <span className="text-slate-400">Arr:</span>{' '}
                          {stop.arrivalAt ? formatTimeString(stop.arrivalAt) : 'Origin'}
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="flex items-center gap-1 font-mono">
                          <span className="text-slate-400">Dep:</span>{' '}
                          {stop.departureAt ? formatTimeString(stop.departureAt) : 'Destination'}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </motion.div>
          </div>
        )}

        <div className="flex justify-end pt-3 border-t border-surface-border/60">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
