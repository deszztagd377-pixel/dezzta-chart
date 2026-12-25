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
  expect(app).toContain('aria-label="Chart workspace"');
  expect(css).toContain('.markets-workspace');
  expect(css).not.toMatch(/grid-template-rows:\s*minmax\(320px,\s*1fr\)\s+auto\s+auto\s+auto/);
 });
});
