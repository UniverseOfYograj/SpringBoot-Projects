export interface ContinuousTrainLoaderProps {
  message?: string;
  from?: string;
  to?: string;
  speed?: string;
  className?: string;
}

/**
 * Continuous Geometric Train Loading Animation.
 *
 * Implements Section G of RAILORA_WORLD_CLASS_UI_UX_RESEARCH.md:
 * - Minimalist geometric train SVG running along an endless looped rail track.
 * - Continuous stroke-dasharray & stroke-dashoffset animation for track traversal.
 * - transform: translateX with subtle kinetic bobbing for the high-speed locomotive.
 * - Restrained, elegant Midnight Navy (#0A192F) and Electric Cobalt/Teal (#0F766E, #2DD4BF) aesthetic.
 * - GPU composited: uses only transform and stroke-dashoffset, strictly avoiding layout thrashing.
 * - Respects prefers-reduced-motion natively.
 */
export function ContinuousTrainLoader({
  message = 'Processing reservation with Indian Railways gateway…',
  from,
  to,
  className = '',
}: ContinuousTrainLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center p-6 text-center ${className}`}
    >
      {/* Journey Segment Tag (if provided) */}
      {from && to && (
        <div className="mb-4 inline-flex items-center gap-2.5 rounded-full bg-cobalt-50 border border-cobalt-200 dark:bg-slate-900/90 dark:border-cobalt-500/20 px-3.5 py-1 text-xs font-mono shadow-e1">
          <span className="font-bold text-cobalt-700 dark:text-cobalt-300">{from}</span>
          <span className="text-cobalt-400 dark:text-slate-500 text-xs tracking-widest uppercase">➔</span>
          <span className="font-bold text-cobalt-700 dark:text-cobalt-300">{to}</span>
        </div>
      )}

      {/* Bespoke Geometric Train Canvas */}
      <div className="relative w-72 h-20 overflow-hidden select-none" aria-hidden="true">
        {/* Continuous Guide Track with stroke-dashoffset loop */}
        <svg
          viewBox="0 0 288 80"
          className="absolute inset-0 w-full h-full"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Static Track Foundation Bed */}
          <line
            x1="0"
            y1="56"
            x2="288"
            y2="56"
            stroke="#1E293B"
            strokeWidth="2"
          />

          {/* Animated High-Speed Kinetic Rail Dash Line */}
          <line
            x1="0"
            y1="56"
            x2="288"
            y2="56"
            stroke="#2DD4BF"
            strokeWidth="2"
            strokeDasharray="16 12"
            className="animate-rail-dash opacity-90"
          />

          {/* Ballast / Sleeper Cross-Ties (Looping) */}
          <line
            x1="0"
            y1="60"
            x2="288"
            y2="60"
            stroke="#334155"
            strokeWidth="3"
            strokeDasharray="4 14"
            className="animate-rail-dash opacity-50"
          />
        </svg>

        {/* Minimalist Geometric Locomotive (TranslateX + Kinetic Sway) */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 animate-train-kinetic">
          <svg
            width="112"
            height="36"
            viewBox="0 0 112 36"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="drop-shadow-[0_4px_12px_rgba(20,184,166,0.35)]"
          >
            {/* Coach 1 (Rear) */}
            <rect x="2" y="8" width="34" height="18" rx="3" fill="#0A192F" stroke="#1E3A8A" strokeWidth="1.5" />
            <rect x="7" y="12" width="6" height="5" rx="1" fill="#38BDF8" className="opacity-80" />
            <rect x="16" y="12" width="6" height="5" rx="1" fill="#38BDF8" className="opacity-80" />
            <rect x="25" y="12" width="6" height="5" rx="1" fill="#38BDF8" className="opacity-80" />

            {/* Coach Coupler */}
            <rect x="36" y="17" width="5" height="2.5" rx="1" fill="#64748B" />

            {/* High-Speed Aerodynamic Locomotive Hull */}
            <path
              d="M41 8 H82 C93 8 102 14 107 20 L108 26 H41 V8 Z"
              fill="#0F766E"
              stroke="#2DD4BF"
              strokeWidth="1.5"
            />

            {/* Aerodynamic Windshield */}
            <path
              d="M74 11 H86 C91 11 96 15 99 19 H74 V11 Z"
              fill="#E0F2FE"
              className="opacity-95"
            />

            {/* Front Headlamp Laser Beam */}
            <circle cx="106" cy="22" r="2" fill="#FDE047" />
            <path
              d="M108 22 L120 18 L120 26 Z"
              fill="url(#headlamp-beam)"
              className="opacity-60 pointer-events-none"
            />

            {/* Bogie Wheels */}
            <circle cx="10" cy="28" r="3" fill="#1E293B" stroke="#475569" strokeWidth="1" />
            <circle cx="28" cy="28" r="3" fill="#1E293B" stroke="#475569" strokeWidth="1" />
            <circle cx="50" cy="28" r="3" fill="#1E293B" stroke="#2DD4BF" strokeWidth="1" />
            <circle cx="72" cy="28" r="3" fill="#1E293B" stroke="#2DD4BF" strokeWidth="1" />
            <circle cx="94" cy="28" r="3" fill="#1E293B" stroke="#2DD4BF" strokeWidth="1" />

            {/* Gradients */}
            <defs>
              <linearGradient id="headlamp-beam" x1="108" y1="22" x2="120" y2="22" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FDE047" stopOpacity="0.8" />
                <stop offset="1" stopColor="#FDE047" stopOpacity="0" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      </div>

      {/* Semantic Captioned Status Text */}
      <p className="mt-2 text-xs font-medium text-ink-secondary">
        {message}
      </p>
    </div>
  );
}
