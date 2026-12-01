interface HighSpeedTrainLoaderProps {
  message?: string;
  from?: string;
  to?: string;
  compact?: boolean;
  speed?: string;
}

/**
 * Minimalist Luxury Train Loader.
 *
 * Micro-Craftsmanship:
 * - Ultra-compact, gentle on eyes (soft slate-800, subtle teal glow)
 * - Rotating coach wheels with tactile suspension bounce
 * - Soft floating steam/smoke trail drifting backwards
 * - Dynamic journey pill (e.g., NDLS ➔ PNBE) with live pulse
 * - Zero layout shift, mobile-lightweight GPU CSS
 */
export function HighSpeedTrainLoader({
  message = 'Searching available trains…',
  from,
  to,
  compact = false,
}: HighSpeedTrainLoaderProps) {
  return (
    <div
      aria-hidden="true"
      className={`mx-auto w-full max-w-lg rounded-2xl border border-cobalt-500/15 bg-gradient-to-b from-slate-900/90 to-slate-950/90 px-6 py-5 text-center shadow-lg backdrop-blur-md ${
        compact ? 'py-4' : ''
      }`}
    >
      {/* ── Dynamic Source ➔ Destination Pill ── */}
      {from && to && (
        <div className="mb-4 inline-flex items-center gap-3 rounded-full bg-slate-800/80 border border-white/10 px-4 py-1 text-xs font-mono shadow-inner">
          <span className="font-bold text-cobalt-300 tracking-wide">{from}</span>
          <span className="text-slate-500 flex items-center gap-1">
            <span className="h-1 w-1 rounded-full bg-cobalt-400 animate-ping" />
            <span className="text-xs tracking-widest uppercase">LINE</span>
            ➔
          </span>
          <span className="font-bold text-cobalt-300 tracking-wide">{to}</span>
        </div>
      )}

      {/* ── Minimalist Steam Engine & Motion Track ── */}
      <div className="relative mx-auto h-16 w-64 overflow-hidden">
        
        {/* Soft Smoke / Steam Puffs floating backwards */}
        <div className="absolute top-2 left-16 flex items-center pointer-events-none">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-400/30 animate-steam-1" />
          <span className="h-3 w-3 rounded-full bg-slate-400/25 animate-steam-2 ml-1" />
          <span className="h-3.5 w-3.5 rounded-full bg-slate-400/20 animate-steam-3 ml-1" />
        </div>

        {/* The Train Chassis */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center animate-subtle-chug">
          {/* Engine Body SVG */}
          <svg
            viewBox="0 0 140 38"
            className="w-36 h-auto drop-shadow-[0_4px_10px_rgba(20,184,166,0.25)]"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Front Chimney / Funnel */}
            <rect x="100" y="4" width="7" height="10" rx="1.5" fill="#475569" />
            <path d="M98 4 L109 4 L107 8 L100 8 Z" fill="#64748B" />

            {/* Rear Passenger Coach */}
            <rect x="6" y="10" width="48" height="20" rx="4" fill="#1E293B" stroke="#334155" strokeWidth="1" />
            {/* Coach Windows */}
            <rect x="12" y="14" width="9" height="7" rx="1.5" fill="#FDE68A" className="opacity-90" />
            <rect x="25" y="14" width="9" height="7" rx="1.5" fill="#FDE68A" className="opacity-90" />
            <rect x="38" y="14" width="9" height="7" rx="1.5" fill="#FDE68A" className="opacity-90" />

            {/* Coupler link */}
            <rect x="54" y="22" width="6" height="3" rx="1" fill="#64748B" />

            {/* Locomotive Engine Cabin */}
            <path
              d="M 60 20 L 72 10 L 115 10 C 122 10 126 14 128 20 L 128 30 L 60 30 Z"
              fill="#0F766E"
              stroke="#2DD4BF"
              strokeWidth="1"
            />
            {/* Locomotive Driver Window */}
            <rect x="74" y="13" width="12" height="7" rx="1.5" fill="#2DD4BF" className="opacity-75" />
            <rect x="90" y="13" width="10" height="7" rx="1.5" fill="#2DD4BF" className="opacity-75" />

            {/* Cowcatcher / Front Buffer */}
            <polygon points="128,26 135,30 128,30" fill="#475569" />

            {/* Headlamp */}
            <circle cx="127" cy="22" r="2" fill="#FEF08A" />
          </svg>

          {/* Rolling Wheels Row */}
          <div className="flex items-center gap-4 -mt-1.5 z-10">
            {/* Coach Wheels */}
            <div className="flex gap-4 pl-1">
              <span className="h-3.5 w-3.5 rounded-full border border-slate-400 bg-slate-700 flex items-center justify-center animate-spin">
                <span className="h-1.5 w-0.5 bg-slate-300" />
              </span>
              <span className="h-3.5 w-3.5 rounded-full border border-slate-400 bg-slate-700 flex items-center justify-center animate-spin">
                <span className="h-1.5 w-0.5 bg-slate-300" />
              </span>
            </div>

            {/* Engine Driving Wheels */}
            <div className="flex gap-2 pl-3">
              <span className="h-4 w-4 rounded-full border-2 border-cobalt-300 bg-slate-800 flex items-center justify-center animate-spin">
                <span className="h-2 w-0.5 bg-cobalt-300" />
              </span>
              <span className="h-4 w-4 rounded-full border-2 border-cobalt-300 bg-slate-800 flex items-center justify-center animate-spin">
                <span className="h-2 w-0.5 bg-cobalt-300" />
              </span>
              <span className="h-4 w-4 rounded-full border-2 border-cobalt-300 bg-slate-800 flex items-center justify-center animate-spin">
                <span className="h-2 w-0.5 bg-cobalt-300" />
              </span>
            </div>
          </div>
        </div>

        {/* Minimal Railway Track Line */}
        <div className="absolute bottom-1 left-0 right-0 h-[1.5px] bg-slate-700 overflow-hidden">
          <div className="h-full w-full opacity-60 animate-track-rush" />
        </div>
      </div>

      {/* Gentle Status Text */}
      <p className="mt-2 text-xs font-medium text-slate-400 animate-pulse">
        {message}
      </p>
    </div>
  );
}
