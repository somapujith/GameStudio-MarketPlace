// An aborted or failed async build (scene/index.js buildScene: the generator's `finally` runs `undo` when the build did not finish) must give back every window /
// document listener and DOM element it made: a DISPLAY_EVENT listener left behind called a dead governor on the next Settings change, a stale "-- fps" label
// stayed over the next stall, a MEMORY_EVENT listener and the battery hints kept a disposed scene alive (docs/people/gov-fix.md, finding 11). The build needs
// WebGL, so this reads the source: every listener the build adds on window / document has its removal pushed onto `undo` right after it.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
const build = src.slice(src.indexOf('function* buildScene('), src.indexOf('  built = true;'));
/** The argument text of every `undo.push(...)` of the build (balanced parentheses: a pushed function may span lines). */
const undoArgs = () => {
  const out = [];
  for (let i = build.indexOf('undo.push('); i >= 0; i = build.indexOf('undo.push(', i + 1)) {
    let depth = 0;
    let j = i + 'undo.push'.length;
    for (; j < build.length; j++) {
      if (build[j] === '(') depth++;
      else if (build[j] === ')' && --depth === 0) break;
    }
    out.push(build.slice(i + 'undo.push('.length, j));
  }
  return out.join('\n');
};

describe('an aborted scene build gives back its listeners and the fps label', () => {
  it('every window / document listener added during the build is removed through undo', () => {
    const adds = [...build.matchAll(/\b(window|document)\.addEventListener\((\w+), (\w+)\)/g)].map((m) => ({ target: m[1], event: m[2], fn: m[3] }));
    expect(adds.map((a) => a.event).sort()).toEqual(['DISPLAY_EVENT', 'MEMORY_EVENT', 'MEMORY_EVENT']);
    const undos = undoArgs();
    for (const a of adds) expect(undos, `${a.target} ${a.event}`).toContain(`${a.target}.removeEventListener(${a.event}, ${a.fn})`);
  });
  it('the fps label, the device-hint watcher and the loop are disposed through undo too', () => {
    const undos = undoArgs();
    expect(undos).toContain('fpsMeter.dispose()');
    expect(undos).toContain('stopHints?.()');
    expect(undos).toContain('loop.dispose()');
    expect(undos).toContain('clearTimeout(memoryTimer)');
  });
});
