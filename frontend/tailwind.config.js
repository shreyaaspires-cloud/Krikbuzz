/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#07120F',
        card: '#101C19',
        card2: '#0C1714',
        line: '#1E322C',
        accent: '#3DDC84',
        aidark: '#123123',
        ai: '#8B5CF6',
        aibg: '#1E1635',
        wicket: '#E5484D',
        wicketbg: '#341619',
        muted: '#A7B5B0',
        fg: '#EAF2EF',
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        xl2: '1.25rem',
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(61,220,132,0.18), 0 10px 30px -12px rgba(61,220,132,0.25)',
      },
    },
  },
  plugins: [],
};
