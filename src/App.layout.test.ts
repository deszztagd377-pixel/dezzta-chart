import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
describe('hybrid mobile workspace layout',()=>{
 it('keeps chart isolated and adds a dedicated current-pair detail destination',()=>{
  const app=readFileSync(new URL('./App.tsx',import.meta.url),'utf8');
  const css=readFileSync(new URL('./App.css',import.meta.url),'utf8');
  expect(app).toContain("activeItem === 'markets'");
  expect(app).toContain('Market Feeds');
  expect(app).toContain('MarketDetailPanel');
  expect(app).toContain('Market Detail in This Pair');
  const nav = readFileSync(new URL('./components/BottomNav.tsx', import.meta.url), 'utf8');
  expect((nav.match(/id: '/g) ?? [])).toHaveLength(5);
  expect(app).toContain('onOpenAnalysis={() => setActiveItem(\'pair-detail\')}');
  expect(app).toContain('aria-label="Chart workspace"');
  expect(app).toContain('selectPreferredSpotInstrument(instruments)');
  expect(app).toContain('<ChartTerminalPlaceholder />');
  expect(app).toContain(') : selectedContract ? (');
  expect(app).toContain('setSelectedSpotChart((current) => current ?? preferred)');
  expect(app).toContain('Selecting metadata never enables');
  expect(css).toContain('.markets-workspace');
  expect(css).toContain('radial-gradient(ellipse at 12% -8%');
  expect(css).toContain('markets-workspace__intro');
  expect(css).toContain('prefers-reduced-motion:reduce');
  expect(css).not.toMatch(/grid-template-rows:\s*minmax\(320px,\s*1fr\)\s+auto\s+auto\s+auto/);
 });
});
