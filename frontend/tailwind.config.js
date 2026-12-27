/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#07120F',
        card: '#101C19',
        card2: '#0B1713',
        elevated: '#14241F',
        line: '#1B2E28',
        line2: '#264037',
        accent: '#3DDC84',
        'accent-hover': '#58E698',
        'accent-press': '#2EC972',
        aidark: '#123123',
        ai: '#8B5CF6',
        aibg: '#1D1533',
        aitext: '#C8B9FF',
        wicket: '#E5484D',
        wicketbg: '#321518',
        warn: '#EAB949',
        warnbg: '#2A2210',
        muted: '#A7B5B0',
        fg: '#F3F7F5',
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        xl2: '1.125rem',
      },
      boxShadow: {
        card: '0 1px 0 rgba(255,255,255,0.025) inset, 0 8px 24px -16px rgba(0,0,0,0.65)',
        focus: '0 0 0 2px rgba(61,220,132,0.35)',
        accent: '0 8px 20px -12px rgba(61,220,132,0.45)',
      },
      keyframes: {
        'chip-in': {
          '0%': { transform: 'scale(0.86)', opacity: '0.5' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'fade-up': {
          '0%': { transform: 'translateY(6px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        'dot-bounce': {
          '0%, 80%, 100%': { transform: 'translateY(0)', opacity: '0.45' },
          '40%': { transform: 'translateY(-3px)', opacity: '1' },
        },
      },
      animation: {
        'chip-in': 'chip-in 180ms ease-out',
        'fade-up': 'fade-up 200ms ease-out',
        'dot-bounce': 'dot-bounce 1.1s infinite ease-in-out',
      },
    },
  },
  plugins: [],
};
