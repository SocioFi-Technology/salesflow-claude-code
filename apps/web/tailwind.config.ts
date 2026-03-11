import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Lead score colours
        hot: '#ef4444',    // red-500
        warm: '#f59e0b',   // amber-500
        cold: '#3b82f6',   // blue-500
      },
    },
  },
  plugins: [],
} satisfies Config
