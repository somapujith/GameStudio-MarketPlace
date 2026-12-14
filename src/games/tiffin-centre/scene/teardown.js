// Teardown that cannot be cut short: every step runs even when an earlier one throws (a double dispose, a module that is already gone), so the
// steps at the end (the renderer, the WebGL context) always release what they hold. Each failure is logged once and returned.
//
//   const errors = disposeAll([['street', () => street.dispose()], ['gfx', () => gfx.dispose()]]);

/** Runs every `[name, fn]` step in order; a step that throws is logged (console.error) and skipped. Returns [{ name, error }] of the failures. */
export function disposeAll(steps, { log = (name, err) => console.error(`[tiffin] dispose: ${name} failed`, err) } = {}) {
  const errors = [];
  for (const [name, fn] of steps) {
    try {
      fn();
    } catch (error) {
      errors.push({ name, error });
      try {
        log(name, error);
      } catch {
        /* a logger that throws must not stop the teardown either */
      }
    }
  }
  return errors;
}
