export type VaultThemeId = 'vault' | 'obsidian-amber' | 'midnight-fintech';

export interface VaultTheme {
  id: VaultThemeId;
  name: string;
  hint: string;
  isDefault?: boolean;
  bg: string;
  panel: string;
  panel2: string;
  fg: string;
  muted: string;
  faint: string;
  cyan: string;
  violet: string;
  pink: string;
  ink: string;
  live: string;
  slow: string;
  dead: string;
  border: string;
  /** Optional extended semantic tokens exposed globally on :root */
  tokens?: Record<string, string>;
}

export const DEFAULT_THEME_ID: VaultThemeId = 'vault';

export const ALL_THEMES: VaultTheme[] = [
  {
    id: 'vault',
    name: 'Vault',
    hint: 'Default · Cyan, violet, pink',
    isDefault: true,
    bg: '#050507',
    panel: '#0C0C0E',
    panel2: '#141418',
    fg: '#F5F5F7',
    muted: '#92929E',
    faint: '#7E7E8B',
    cyan: '#00E5FF',
    violet: '#7B5CFF',
    pink: '#FF2FB0',
    ink: '#070708',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(245, 245, 247, 0.14)',
    tokens: {
      '--bg-canvas': '#050507',
      '--bg-surface': '#0C0C0E',
      '--bg-surface-hover': '#141418',
      '--bg-card': '#0C0C0E',
      '--bg-elevated': '#141418',
      '--bg-elevated-hover': '#1C1C22',
      '--accent-primary': '#00E5FF',
      '--accent-primary-hover': '#33ECFF',
      '--accent-secondary': '#7B5CFF',
      '--accent-muted': '#FF2FB0',
      '--accent-positive': '#3DDC97',
      '--accent-chart-secondary': '#7B5CFF',
      '--accent-chart-tertiary': '#FF2FB0',
      '--text-primary': '#F5F5F7',
      '--text-secondary': '#92929E',
      '--text-muted': '#7E7E8B',
      '--border-subtle': 'rgba(245, 245, 247, 0.14)',
      '--border-accent': 'rgba(0, 229, 255, 0.55)',
      '--border-selected': '#00E5FF',
    },
  },
  {
    id: 'obsidian-amber',
    name: 'Matte Obsidian & Warm Amber',
    hint: 'Matte charcoal · warm amber',
    bg: '#0E0F11',
    panel: '#16171A',
    panel2: '#1F2126',
    fg: '#F3F4F6',
    muted: '#D48A3B',
    faint: '#6E7178',
    cyan: '#FF8A00',
    violet: '#C96E12',
    pink: '#8C5319',
    ink: '#0E0F11',
    live: '#FFA026',
    slow: '#D48A3B',
    dead: '#E06444',
    border: 'rgba(255, 255, 255, 0.08)',
    tokens: {
      '--bg-canvas': '#0E0F11',
      '--bg-surface': '#16171A',
      '--bg-surface-hover': '#1F2126',
      '--bg-card': '#16171A',
      '--bg-elevated': '#1F2126',
      '--bg-elevated-hover': '#262930',
      '--accent-primary': '#FF8A00',
      '--accent-primary-hover': '#FFA026',
      '--accent-secondary': '#C96E12',
      '--accent-muted': '#8C5319',
      '--accent-positive': '#FFA026',
      '--accent-chart-secondary': '#C96E12',
      '--accent-chart-tertiary': '#8C5319',
      '--text-primary': '#F3F4F6',
      '--text-secondary': '#D48A3B',
      '--text-muted': '#6E7178',
      '--border-subtle': 'rgba(255, 255, 255, 0.08)',
      '--border-accent': 'rgba(255, 138, 0, 0.55)',
      '--border-selected': '#FF8A00',
    },
  },
  {
    id: 'midnight-fintech',
    name: 'Midnight Navy Fintech',
    hint: 'Midnight navy · electric cobalt',
    bg: '#0B1120',
    panel: '#131C31',
    panel2: '#1B2642',
    fg: '#F8FAFC',
    muted: '#94A3B8',
    faint: '#64748B',
    cyan: '#447CFF',
    violet: '#3B82F6',
    pink: '#A78BFA',
    ink: '#0B1120',
    live: '#2DD4BF',
    slow: '#FBBF24',
    dead: '#F87171',
    border: 'rgba(148, 163, 184, 0.14)',
    tokens: {
      '--bg-canvas': '#0B1120',
      '--bg-surface': '#131C31',
      '--bg-surface-hover': '#223052',
      '--bg-card': '#131C31',
      '--bg-elevated': '#1B2642',
      '--bg-elevated-hover': '#223052',
      '--accent-primary': '#2F6BFF',
      '--accent-primary-hover': '#447CFF',
      '--accent-secondary': '#3B82F6',
      '--accent-muted': '#A78BFA',
      '--accent-positive': '#2DD4BF',
      '--accent-chart-secondary': '#3B82F6',
      '--accent-chart-tertiary': '#A78BFA',
      '--text-primary': '#F8FAFC',
      '--text-secondary': '#94A3B8',
      '--text-muted': '#64748B',
      '--border-subtle': 'rgba(148, 163, 184, 0.14)',
      '--border-accent': 'rgba(47, 107, 255, 0.55)',
      '--border-selected': '#2F6BFF',
    },
  },
];

export function getThemeById(id: string): VaultTheme {
  return ALL_THEMES.find((t) => t.id === id) ?? ALL_THEMES[0];
}
