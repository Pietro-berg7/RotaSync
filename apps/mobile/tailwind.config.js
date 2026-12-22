/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        bg: '#F8FAFC',
        surface: '#FFFFFF',
        border: '#E2E8F0',
        text: '#0F172A',
        muted: '#475569',
        primary: '#1E3A5F',
        'primary-hover': '#16304F',
        'on-primary': '#FFFFFF',
        success: '#15803D',
        warning: '#B45309',
        info: '#1D4ED8',
        danger: '#B91C1C',
      },
    },
  },
  plugins: [],
};
