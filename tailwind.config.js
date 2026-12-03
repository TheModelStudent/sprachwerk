/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Neutral shell. Colour is a scarce resource here: it is spent on gender
        // and on verdicts, and nowhere else.
        ink: {
          950: '#0b0d10',
          900: '#101317',
          850: '#14181d',
          800: '#191e25',
          700: '#232932',
          600: '#333b47',
          500: '#4b5563',
          400: '#6b7383',
          300: '#8b929e',
          200: '#b8bec8',
          100: '#e2e5ea',
          50: '#f4f6f8',
        },
        // SPEC: der = blue, die = red, das = green. Never used for anything else.
        der: '#60a5fa',
        die: '#f87171',
        das: '#4ade80',
        // Verdicts. Always paired with a glyph and a word, never hue alone.
        ok: '#34d399',
        almost: '#fbbf24',
        bad: '#fb7185',
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          'SF Mono',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
    },
  },
  plugins: [],
};
