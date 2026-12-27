/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#FCFBF8',
        card: '#FFFFFF',
        card2: '#F5F4EE',
        elevated: '#F0EFE8',
        line: '#E4E2D9',
        line2: '#D4D2C7',
        accent: '#07543D',
        'accent-hover': '#064632',
        'accent-press': '#043526',
        sage: '#E8EFE6',
        sage2: '#DCE7DA',
        aidark: '#E8EFE6',
        ai: '#07543D',
        aibg: '#E8EFE6',
        aitext: '#07543D',
        live: '#C8322B',
        wicket: '#C8322B',
        wicketbg: '#FBECEB',
        sixgold: '#E6C44D',
        warn: '#8F610C',
        warnbg: '#FBF2DC',
        muted: '#666A65',
        fg: '#1A1F1C',
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        serif: ['"Newsreader"', 'Georgia', '"Times New Roman"', 'Times', 'serif'],
      },
      borderRadius: {
        xl2: '1.125rem',
      },
      boxShadow: {
        card: '0 1px 2px rgba(26,31,28,0.03)',
        soft: '0 4px 16px -8px rgba(26,31,28,0.12)',
        hero: '0 12px 32px -18px rgba(10,28,22,0.35)',
      },
      keyframes: {
        'chip-in': {
          '0%': { transform: 'scale(0.88)', opacity: '0.55' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'fade-up': {
          '0%': { transform: 'translateY(6px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        'dot-bounce': {
          '0%, 80%, 100%': { transform: 'translateY(0)', opacity: '0.4' },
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
