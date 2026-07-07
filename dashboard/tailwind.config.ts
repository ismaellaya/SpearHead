import type { Config } from "tailwindcss";

export default {
  darkMode: 'class',
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)"],
        mono: ["var(--font-geist-mono)"],
        pixel: ["var(--font-geist-pixel-square)"],
      },
      colors: {
        'spear': {
          'bg-dark': 'var(--bg-dark)',
          'bg-main': 'var(--bg-main)',
          'bg-card': 'var(--bg-card)',
          'bg-elevated': 'var(--bg-elevated)',
          'border': 'var(--border-color)',
          'border-light': '#3a3a4a',
          'text': 'var(--text-primary)',
          'text-muted': 'var(--text-muted)',
          'red': 'var(--spear-red)',
          'red-glow': '#ff2222',
          'red-dark': '#aa2222',
          'neon-green': 'var(--neon-green)',
          'neon-cyan': 'var(--neon-cyan)',
          'neon-purple': '#aa66ff',
          'neon-orange': '#ffaa00',
          'neon-magenta': '#ff00ff',
          'neon-pink': '#ff0066',
          'neon-yellow': '#ffff00',
        },
      },
      boxShadow: {
        'neon-red': '0 0 20px rgba(255, 68, 68, 0.4)',
        'neon-green': '0 0 20px rgba(0, 255, 136, 0.4)',
        'neon-cyan': '0 0 20px rgba(0, 255, 204, 0.4)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'glow': 'glow 2s ease-in-out infinite alternate',
      },
      keyframes: {
        glow: {
          '0%': { boxShadow: '0 0 5px rgba(255, 68, 68, 0.3)' },
          '100%': { boxShadow: '0 0 20px rgba(255, 68, 68, 0.6)' },
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
