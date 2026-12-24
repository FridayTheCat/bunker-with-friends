/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        graphite: { 800: '#1f2937', 900: '#111827', 950: '#0b0f14' },
        oliva: { 500: '#6b8e23', 600: '#556b2f', 700: '#3d4f1f' },
        amber: { 400: '#fbbf24', 500: '#f59e0b', 600: '#d97706' },
        acid: { 400: '#84cc16', 500: '#65a30d', 600: '#4d7c0f' },
        alarm: { 500: '#ef4444', 600: '#dc2626' }
      },
      fontFamily: {
        mono: ['"Courier New"', 'Courier', 'monospace'],
        sans: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif']
      },
      animation: {
        tick: 'tick 1s steps(60) infinite',
        pulseSlow: 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite'
      },
      keyframes: {
        tick: { '0%': { transform: 'rotate(0deg)' }, '100%': { transform: 'rotate(360deg)' } }
      }
    }
  },
  plugins: []
};
