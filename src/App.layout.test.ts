import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('mobile chart workspace layout', () => {
  it('allocates four rows and allows the market-data panels to scroll above bottom navigation', () => {
    const css = readFileSync(new URL('./App.css', import.meta.url), 'utf8');
    const workspace = css.match(/\.chart-workspace\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(workspace).toMatch(/grid-template-rows:\s*minmax\(320px,\s*1fr\)\s+auto\s+auto\s+auto/);
    expect(workspace).toMatch(/overflow-y:\s*auto/);
    expect(workspace).toMatch(/overscroll-behavior-y:\s*contain/);
  });
});
