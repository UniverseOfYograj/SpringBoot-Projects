/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: token('bg'),
        'brand-navy': token('brand'),
        cobalt: {
          50: token('cobalt-tint'),
          100: token('cobalt-tint'),
          200: token('cobalt-tint-strong'),
          300: token('cobalt'),
          400: token('cobalt'),
          500: token('cobalt'),
          600: token('cobalt-hover'),
          700: token('cobalt-press'),
          800: token('cobalt'),
          900: token('cobalt'),
        },
        confirm: token('confirm'),
        navy: {
          50: token('sunken'),
          100: token('sunken'),
          200: token('line'),
          300: token('ink-3'),
          400: token('ink-2'),
          500: token('brand'),
          600: token('brand'),
          700: token('brand'),
          800: token('brand'),
          900: token('brand'),
          950: token('brand'),
        },
        surface: {
          base: token('bg'),
          card: token('surface'),
          muted: token('sunken'),
          border: token('line'),
          subtle: token('line'),
        },
        ink: {
          primary: token('ink'),
          secondary: token('ink-2'),
          muted: token('ink-3'),
          disabled: token('ink-3'),
          inverse: token('ink-inverse'),
        },
        status: {
          success: {
            bg: token('success-bg'),
            border: token('confirm'),
            text: token('confirm'),
          },
          warning: {
            bg: token('warning-bg'),
            border: token('amber'),
            text: token('amber-ink'),
          },
          danger: {
            bg: token('danger-bg'),
            border: token('danger'),
            text: token('danger'),
          },
          info: {
            bg: token('info-bg'),
            border: token('cobalt'),
            text: token('brand'),
          },
        },
        slate: {
          850: '#151f32',
        },
      },
      fontFamily: {
        sans: ['Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['Fraunces', 'Georgia', 'serif'],
        mono: ['Geist Mono', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        chip: '4px',
        input: '8px',
        card: '12px',
        sheet: '20px',
      },
      boxShadow: {
        e1: '0 1px 2px rgb(11 27 51 / 0.06)',
        e2: '0 8px 24px -8px rgb(11 27 51 / 0.14)',
        e3: '0 24px 64px -16px rgb(11 27 51 / 0.28)',
        card: '0 1px 2px rgb(11 27 51 / 0.06)',
        'card-hover': '0 8px 24px -8px rgb(11 27 51 / 0.14)',
        modal: '0 24px 64px -16px rgb(11 27 51 / 0.28)',
      },
      transitionDuration: {
        fast: '120ms',
        normal: '220ms',
        emphasized: '360ms',
      },
      transitionTimingFunction: {
        editorial: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      },
    },
  },
  plugins: [],
};
