import type { Config } from 'tailwindcss';
export default {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}'],
  theme: { extend: { colors: {
    bg: 'var(--bg)', panel: 'var(--panel)', fg: 'var(--fg)', muted: 'var(--muted)',
    line: 'var(--line)', accent: 'var(--accent)', 'accent-fg': 'var(--accent-fg)' } } },
} satisfies Config;
