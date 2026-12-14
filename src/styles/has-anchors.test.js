import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DOC_FLAGS } from '@/components/shell/docFlags.js';

// No `:has()` anchored on the document or the hub shell (docs/people/shell-css.md). A `:has()` whose compound is html, body,
// :root or `.hub-app` makes Chrome re-match that element against the whole document after ANY node is inserted or removed
// anywhere (a game HUD's counter included): 9-38 ms per style recalc on a 4x throttled CPU. Such state is a class on <html>
// set by the component that owns it (components/shell/docFlags.js). A `:has()` on a small component that looks at its own
// children stays (its re-match is that component's subtree only).

const here = fileURLToPath(new URL('.', import.meta.url));
const strip = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

function cssFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...cssFiles(p));
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}

/** The compound selector a `:has(` at `at` belongs to (walking back over nested functions such as `:not(` and `:is(...)`). */
export function compoundOf(css, at) {
  let depth = 0;
  let i = at - 1;
  for (; i >= 0; i--) {
    const ch = css[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth > 0) depth--;
      // else: `:has(` sits inside an enclosing function (`:not(:has(...))`): keep walking, it is the same compound
    } else if (depth === 0 && /[\s>+~,{};]/.test(ch)) break;
  }
  return css.slice(i + 1, at);
}

const ROOTISH = /^(?:html|body|:root|\.hub-app(?![\w-]))/;

describe('compoundOf', () => {
  it('finds the compound a :has() hangs on', () => {
    const c = (s) => compoundOf(s, s.indexOf(':has('));
    expect(c('html:has(.hub-app) { }')).toBe('html');
    expect(c('.x, body:has(.hub-app) { }')).toBe('body');
    expect(c(":root:is([data-route='hub'], [data-route='lobby']):not(:has(.adm)) .ho-modal {")).toBe(":root:is([data-route='hub'], [data-route='lobby']):not(");
    expect(c('.hub-app:has(.cj-lb) .hub-main {')).toBe('.hub-app');
    expect(c('.hub-app .hub-topbar__inner:has(.meta) {')).toBe('.hub-topbar__inner');
    expect(c(':root .cj-ov-modal:has(.cj-rules-modal) {')).toBe('.cj-ov-modal');
    expect(c('.hub-app--lobby:has(.x) {')).toBe('.hub-app--lobby');
  });
  it('tells root-anchored compounds from component ones', () => {
    for (const s of ['html', 'body', ':root', ":root:is([data-route='hub']):not(", '.hub-app', '.hub-app:is(.a)']) expect(ROOTISH.test(s)).toBe(true);
    for (const s of ['.hub-topbar__inner', '.cj-ov-modal', '.hub-app--lobby', '.cj-strips', '.hub-page']) expect(ROOTISH.test(s)).toBe(false);
  });
});

describe('app stylesheets', () => {
  const files = cssFiles(here).map((f) => ({ name: relative(here, f).replace(/\\/g, '/'), css: strip(readFileSync(f, 'utf8')) }));

  it('have no :has() anchored on html, body, :root or .hub-app', () => {
    const bad = [];
    for (const { name, css } of files) {
      for (const m of css.matchAll(/:has\(/g)) {
        const comp = compoundOf(css, m.index);
        if (ROOTISH.test(comp)) bad.push(`${name}: ${comp}:has(...`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('read every <html> flag the shell sets, and no flag it does not set', () => {
    const all = files.map((f) => f.css).join('\n');
    for (const flag of Object.values(DOC_FLAGS)) expect(all, flag).toMatch(new RegExp(`\\.${flag}(?![\\w-])`));
    // (other `has-*` classes exist on components, e.g. the toast's `has-action`: only the shell's own family is checked)
    const used = new Set([...all.matchAll(/\.(has-(?:hub-app|adm|cj-[a-z][\w-]*))(?![\w-])/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(Object.values(DOC_FLAGS).sort());
  });
});
