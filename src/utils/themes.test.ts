import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_THEMES, DEFAULT_THEME_ID, getThemeById } from '../data/themes';

test('ALL_THEMES exposes exactly the default Vault theme plus the two new optional themes', () => {
  assert.deepEqual(
    ALL_THEMES.map((t) => t.id),
    ['vault', 'obsidian-amber', 'midnight-fintech']
  );
  assert.equal(DEFAULT_THEME_ID, 'vault');
  assert.equal(ALL_THEMES[0].id, 'vault');
});

test('removed legacy theme IDs fall back cleanly to the default Vault theme', () => {
  for (const legacyId of ['emerald', 'arctic', 'ember', 'royal', 'amber', 'unknown', '']) {
    assert.equal(getThemeById(legacyId).id, 'vault');
  }
});

test('Matte Obsidian & Warm Amber tokens match the requested specification', () => {
  const theme = getThemeById('obsidian-amber');
  assert.equal(theme.name, 'Matte Obsidian & Warm Amber');
  assert.equal(theme.bg, '#0E0F11');
  assert.equal(theme.panel, '#16171A');
  assert.equal(theme.panel2, '#1F2126');
  assert.equal(theme.tokens?.['--bg-canvas'], '#0E0F11');
  assert.equal(theme.tokens?.['--bg-surface'], '#16171A');
  assert.equal(theme.tokens?.['--bg-surface-hover'], '#1F2126');
  assert.equal(theme.tokens?.['--accent-primary'], '#FF8A00');
  assert.equal(theme.tokens?.['--accent-secondary'], '#C96E12');
  assert.equal(theme.tokens?.['--accent-muted'], '#8C5319');
  assert.equal(theme.tokens?.['--text-primary'], '#F3F4F6');
  assert.equal(theme.tokens?.['--text-secondary'], '#D48A3B');
  assert.equal(theme.tokens?.['--text-muted'], '#6E7178');
  assert.equal(theme.tokens?.['--border-subtle'], 'rgba(255, 255, 255, 0.08)');
  assert.equal(theme.tokens?.['--border-accent'], 'rgba(255, 138, 0, 0.55)');
});

test('Midnight Navy Fintech tokens match the requested specification', () => {
  const theme = getThemeById('midnight-fintech');
  assert.equal(theme.name, 'Midnight Navy Fintech');
  assert.equal(theme.bg, '#0B1120');
  assert.equal(theme.panel, '#131C31');
  assert.equal(theme.panel2, '#1B2642');
  assert.equal(theme.tokens?.['--bg-canvas'], '#0B1120');
  assert.equal(theme.tokens?.['--bg-card'], '#131C31');
  assert.equal(theme.tokens?.['--bg-elevated'], '#1B2642');
  assert.equal(theme.tokens?.['--bg-elevated-hover'], '#223052');
  assert.equal(theme.tokens?.['--accent-primary'], '#2F6BFF');
  assert.equal(theme.tokens?.['--accent-primary-hover'], '#447CFF');
  assert.equal(theme.tokens?.['--accent-positive'], '#2DD4BF');
  assert.equal(theme.tokens?.['--accent-chart-secondary'], '#3B82F6');
  assert.equal(theme.tokens?.['--accent-chart-tertiary'], '#A78BFA');
  assert.equal(theme.tokens?.['--text-primary'], '#F8FAFC');
  assert.equal(theme.tokens?.['--text-secondary'], '#94A3B8');
  assert.equal(theme.tokens?.['--text-muted'], '#64748B');
  assert.equal(theme.tokens?.['--border-subtle'], 'rgba(148, 163, 184, 0.14)');
  assert.equal(theme.tokens?.['--border-selected'], '#2F6BFF');
});
