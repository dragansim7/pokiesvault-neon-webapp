export interface VaultTheme {
  id: string;
  name: string;
  hint: string;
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
}

export const ALL_THEMES: VaultTheme[] = [
  {
    id: 'vault',
    name: 'Vault',
    hint: 'Cyan, violet, pink',
    bg: '#050507',
    panel: '#0C0C0E',
    panel2: '#141418',
    fg: '#F5F5F7',
    muted: '#92929E',
    faint: '#6F6F79',
    cyan: '#00E5FF',
    violet: '#7B5CFF',
    pink: '#FF2FB0',
    ink: '#070708',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(245, 245, 247, 0.13)',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    hint: 'Mint and gold',
    bg: '#06110C',
    panel: '#0C1A14',
    panel2: '#12241C',
    fg: '#F3F7F4',
    muted: '#8EA398',
    faint: '#6D8074',
    cyan: '#3DFFC5',
    violet: '#1FA87A',
    pink: '#D6B25E',
    ink: '#04110C',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(243, 247, 244, 0.13)',
  },
  {
    id: 'arctic',
    name: 'Arctic',
    hint: 'Ice and steel',
    bg: '#070B12',
    panel: '#101722',
    panel2: '#172033',
    fg: '#F4F7FB',
    muted: '#93A0B5',
    faint: '#6E7C90',
    cyan: '#8FD6FF',
    violet: '#6AA6FF',
    pink: '#D7E4F5',
    ink: '#05080E',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(244, 247, 251, 0.13)',
  },
  {
    id: 'ember',
    name: 'Ember',
    hint: 'Amber and copper',
    bg: '#100806',
    panel: '#1A100C',
    panel2: '#261812',
    fg: '#F8F3EF',
    muted: '#B5A197',
    faint: '#8A786C',
    cyan: '#FFB15A',
    violet: '#FF6A3D',
    pink: '#FF4D6A',
    ink: '#0C0604',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(248, 243, 239, 0.13)',
  },
  {
    id: 'royal',
    name: 'Royal',
    hint: 'Gold and violet',
    bg: '#0A0812',
    panel: '#141022',
    panel2: '#1C1730',
    fg: '#F6F4FB',
    muted: '#A39BB8',
    faint: '#7C748F',
    cyan: '#E6C36A',
    violet: '#9B6BFF',
    pink: '#F0A3FF',
    ink: '#07060E',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(246, 244, 251, 0.13)',
  },
  {
    id: 'amber',
    name: 'Amber',
    hint: 'Dark gold',
    bg: '#070605',
    panel: '#12100D',
    panel2: '#1B1814',
    fg: '#F4EFE8',
    muted: '#A89886',
    faint: '#7D6E5E',
    cyan: '#F6D7A2',
    violet: '#E0A04A',
    pink: '#8D5A22',
    ink: '#0B0907',
    live: '#3DDC97',
    slow: '#E2B657',
    dead: '#FF6C82',
    border: 'rgba(244, 239, 232, 0.13)',
  },
];

export function getThemeById(id: string): VaultTheme {
  return ALL_THEMES.find((t) => t.id === id) ?? ALL_THEMES[0];
}
