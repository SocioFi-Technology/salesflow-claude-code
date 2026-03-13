import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Brand primary (indigo-based)
        brand: {
          50:  '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
        },
        // Lead score colours
        hot:  '#ef4444',   // red-500
        warm: '#f59e0b',   // amber-500
        cold: '#3b82f6',   // blue-500
      },
    },
  },
  plugins: [],
} satisfies Config
