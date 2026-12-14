# shell-css: no more root-anchored `:has()` (branch `people/shell-css`)

Owner's requirement: Tiffin Centre never under 30 fps on any PC. The cpu-floor stream found a site-wide cost outside the game: the app
shell's stylesheets had `:has()` rules anchored on `html`, `body`, `:root` and `.hub-app` (the hub shell, which wraps every hub page).
Chrome marks every element it walks while checking such a rule's argument; after that, ANY node inserted or removed anywhere in the
document (every React commit, every text node the game HUD replaces) makes the next style recalc re-match html / body / `.hub-app`
against the whole document. On the game route there is no `.hub-app`, so `html:has(.hub-app)` and `body:has(.hub-app)` had to walk the
WHOLE document to prove it absent, on every recalc.

This stream replaced every one of them with a class on `<html>` that the component owning the state sets, and the stylesheets read the
class. Nothing looks or behaves differently (proof below).

**In short**: 28 selectors in 6 stylesheets, 9 components that now set the flags, one new module (`docFlags.js`) with its test, a guard test. Parity: 232 before / after pairs
(12 routes, 4 scenarios, 4 viewports, with strips, dialogs and toasts) with the computed style of every element compared: no difference
that the old build does not also show against itself. Effect: the html / body "Affected by :has()" invalidations in a busy 4x shift
go from 212-410 per 5 s to 0; each DOM mutation's recalc gets 26-72 us of main-thread time cheaper at the game's size (more on a bigger
page, ~17-30 us per 1 000 elements). That is real but small: it does not move the 4x frame rate measurably on its own, and the recalcs
stay expensive for other reasons (open issues).

## What changed

### The mechanism: `src/components/shell/docFlags.js` (new)

* `holdDocFlag(name, root = <html>) -> release`: counted holds; the class is on `<html>` while at least one hold is out (React
  StrictMode's double mount, a remount overlapping the old owner's cleanup, two owners of one flag never clear each other). A release
  is single-use. `<html>` is written only when the flag actually turns on or off.
* `useDocFlag(name, on = true)`: holds the flag from a **layout effect**, i.e. in the same commit as the element it describes, before the
  first paint, like the `:has()` rule that matched the element as soon as it was in the DOM.
* `stripsFlagRef`: a stable ref callback for the strips slot (`.cj-strips`) that holds `has-cj-strips` while
  `stripsShowing(slot)`: the JS form of `.cj-strips:has(> :not(.hub-noticeslot), > .hub-noticeslot:not(:empty))` (any element child that
  is not the notice slot, or a notice slot that is not `:empty` in Chrome's sense: an empty text node or a comment is empty, a space is
  not). A `MutationObserver` on the slot alone (childList + characterData, its own few nodes) re-checks it; its callback runs before the
  next frame, as the `:has()` restyle did. React 19 runs the ref's returned cleanup when the slot goes away.
* `DOC_FLAGS`: `has-hub-app`, `has-adm`, `has-cj-lb`, `has-cj-pro`, `has-cj-shop`, `has-cj-strips`, `has-cj-ov-install`.

### Every selector changed (before -> after)

28 selectors in 6 files. Specificity is unchanged except the two strips rules (see the note under the table).

| file | before | after | owner of the flag | specificity |
|---|---|---|---|---|
| `styles/cine.css` (canvas) | `html:has(.hub-app)`, `body:has(.hub-app)` | `html.has-hub-app`, `.has-hub-app body` | AppShell, the lobby's `Shell` / `Solo`, SuspendedScreen | (0,1,1) = (0,1,1) |
| `styles/cine/overlays.css` (13 selectors: the legacy-token remap, the 10 online Sheet / ConfirmDialog rules, the 2 reduced-motion ones) | `:root:is([data-route='hub'], [data-route='lobby']):not(:has(.adm, .adm-page)) .ho-modal ...` | `:root:is([data-route='hub'], [data-route='lobby']):not(.has-adm) .ho-modal ...` | AdminLayout, AdminApp (session check), AdminSession (forbidden) | (0,4,0)+ = same |
| `styles/cine/overlays.css` (2, `@media (max-width: 1279px)` and `(900px..1279px)`) | `:root[data-route='hub']:has(.cj-ov-install) .hh-toasts.xs-toasts` | `:root[data-route='hub'].has-cj-ov-install .hh-toasts.xs-toasts` | InstallPrompt (while the card is up) | (0,5,0) = (0,5,0) |
| `styles/cine/shell.css` | `.hub-app:has(.cj-strips > :not(.hub-noticeslot), .cj-strips > .hub-noticeslot:not(:empty)) .cj-pagehead` | `.has-cj-strips .hub-app .cj-pagehead` | AppShell's strips slot (`stripsFlagRef`) | (0,5,0) -> (0,3,0) |
| `styles/cine/profile.css` | `.hub-app:has(.cj-strips > ..., ...) .cj-pro-hero` | `.has-cj-strips .hub-app .cj-pro-hero` | same | (0,5,0) -> (0,3,0) |
| `styles/cine/profile.css` (2) | `.hub-app:has(.cj-pro) .hub-container`, `... .hub-main` | `.has-cj-pro .hub-app .hub-container`, `... .hub-main` | Profile | (0,3,0) = (0,3,0) |
| `styles/cine/leaderboard.css` (5) | `.hub-app:has(.cj-lb)`, `... :is(.xl-footer, .hub-footslot)`, `... .hub-body`, `... .hub-main`, `... .hub-container` | `.has-cj-lb .hub-app`, `.has-cj-lb .hub-app :is(...)`, ... | Leaderboard | (0,2,0) / (0,3,0) = same |
| `styles/cine/shop.css` (2) | `.hub-app:has(.cj-shop) .hub-container`, `... .hub-main` | `.has-cj-shop .hub-app .hub-container`, `... .hub-main` | Shop | (0,3,0) = (0,3,0) |

The strips rules drop from (0,5,0) (a `:has()` counts its most specific argument, `.cj-strips > .hub-noticeslot:not(:empty)` = 3 classes)
to (0,3,0). They still win: a static audit of every rule in `src/**/*.css` that sets `padding` / `padding-top` / `padding-block` on an
element carrying `.cj-pagehead`, `.cj-browse-head`, `.cj-lb-head`, `.cj-shop-head`, `.cj-adda-head__row` or `.cj-pro-hero` finds only
(0,1,0) and (0,2,0) rules (`.cj-pagehead`, `.cj-lb-head.cj-pagehead`, `.cj-pro-hero` and its `@media (max-width: 999px)` copy), and the
computed-style comparison below has a strip in every hub page at four viewports with no difference.

`:has(.adm, .adm-page)`: `.adm-page` only ever renders inside the console's `.adm` frame (AdminLayout), so `has-adm` follows the frames:
AdminLayout, AdminApp's "checking your session" screen and AdminSession's 401 / 403 screen, the three places that render `.adm`.

### JS files touched (each sets the flag for the element it renders)

* `src/components/shell/docFlags.js` (new, the mechanism above) and `docFlags.test.js` (new).
* `src/components/shell/AppShell.jsx`: `useDocFlag(DOC_FLAGS.hubApp)` (both of its branches render a `.hub-app`: its own, or
  SuspendedScreen's); `ref={stripsFlagRef}` on `.cj-strips`.
* `src/pages/Lobby.jsx`: `useDocFlag(DOC_FLAGS.hubApp)` in `Shell` and `Solo` (the two `.hub-app` roots of /lobby/:code).
* `src/platform/notifications/SuspendedScreen.jsx`: `useDocFlag(DOC_FLAGS.hubApp)` (its own `.hub-app nt-susp`).
* `src/pages/Leaderboard.jsx`, `src/pages/Profile.jsx`, `src/pages/Shop.jsx`: `useDocFlag(DOC_FLAGS.leaderboard | profile | shop)` (each
  page always renders its `.cj-lb` / `.cj-pro` / `.cj-shop` root; no early return).
* `src/components/admin/AdminLayout.jsx`: `useDocFlag(DOC_FLAGS.admin)`; `src/pages/admin/AdminApp.jsx`: `useDocFlag(DOC_FLAGS.admin,
  loading)` in AdminApp and `useDocFlag(DOC_FLAGS.admin, forbidden)` in AdminSession (their `.adm adm--solo` screens).
* `src/components/shell/InstallPrompt.jsx`: `useDocFlag(DOC_FLAGS.install, up)` where `up` is the card's own show condition (the hook
  sits before the early return).

### `:has()` rules kept, and why each is cheap

Each of these is anchored on a small component and looks at that component's own children or a few descendants. Chrome only walks
up to it from a mutation inside it, and the re-match is that component's subtree: cheap, and none of them is on the game page.

| file | selector | why it is cheap |
|---|---|---|
| `admin.css` | `.adm-seg__btn:has(input:focus-visible)` | a segmented button and its radio input (admin only) |
| `boardart.css` | `.hb-tip__status:not(:has(.hb-tip__piece))` | one tooltip line |
| `cine/account.css` | `.cj-acc-avatar:has(input:focus-visible)` | one avatar picker cell |
| `cine/browse.css` | `.cj-browse-row:has(.cj-browse-row__link:focus-visible)` | one row |
| `cine/browse.css` | `.cj-browse-grid:has(> li:last-child:nth-child(-n + 4))` | a grid's direct children only |
| `cine/home.css` | `.cj-home-play .cj-row:has(> li:only-child)` | a row's direct children only |
| `cine/leaderboard.css` | `.cj-lb-card__chips:not(:has(.cj-lb-you))` | one card's chips |
| `cine/profile.css` | `.cj-pro-reward:has([data-rarity])`, `.cj-pro-ach-grid:has(> :nth-child(4):last-child)` | a reward chip; a grid's direct children |
| `cine/rules-dialog.css` | `:root .cj-ov-modal:has(.cj-rules-modal)` | the subject is the dialog itself (exists only while it is open; `:root` is a plain ancestor, not the anchor) |
| `cine/share-sheet.css` (3) | `:root .ho-modal:has(.lp-sheet) ...` | same: the sheet's own root |
| `cine/shell.css` | `.cj-strips:has(> :not(.hub-noticeslot), > .hub-noticeslot:not(:empty))` | the strips slot's own padding, children only (a handful of nodes); `stripsFlagRef` computes the same test for the page heads |
| `cine/shell.css` | `.cj-nav__pill:not(:has(.cj-coins, .nt-bell, .bd-bell, .cj-nav__signin, .tour-help))` (phones) | the nav pill |
| `hubhome.css` | `.hh2-gcard:has(.hh2-gcard__link:focus-visible)` | one game card |
| `jalebi-layout.css` (6, 1000-1439px) | `.hub-app .hub-topbar__inner:has(.hub-userchip__meta) ...` | the top bar's inner row (`.hub-app` is a plain ancestor) |
| `mappicker.css` | `.mp-opt:not(:has(.mp-opt__te))` | one option |
| `phone.css` (2) | `.pp--row .pp__btn:has(.sg__pill)`, `.pp__slot:has(.sg__pill)` | one player pod's button / slot |
| `power-opp.css` (5) | `.hg-pod__ava:has(> .pwo-corner)`, `.pwo-corner:has(+ .pwo-flags ...)`, `.pwo-chips--sm:has(.pwo-chip + .pwo-chip) ...` | one pod's avatar / chips |
| `publisher-screens.css` | `.hub-app :is(.ho-avatars label, .sa-avatar):has(input:focus-visible)` | one avatar label |
| `tour-pages.css` | `.hub-page:has(> .tourslot--corner)` | the page root, but a children-only argument: only a mutation in a direct child walks up to it, and its re-check is its direct children |
| `tour-pages.css` | `.sr-topbar:has(.tourslot) .sr-topbar__back` | a top bar |

`src/styles/has-anchors.test.js` keeps it that way: it fails if any stylesheet under `src/styles/` gets a `:has()` whose compound is
`html`, `body`, `:root` or `.hub-app` again (checked: it fails on the old `cine.css` and `leaderboard.css`).

## Parity: nothing looks different

Harness: `scripts/perf/shell-css-parity.mjs` (new). Two headless Chromes (SwiftShader: deterministic pixels, no GPU lock), one per
build (`before` = `people/base` on 5848, `after` = this branch on 5849, both production builds), driven step by step together: same
viewport, same route, same mocked API (every `/api/*` answered by the harness), Date and Math.random seeded identically, storage cleared
per page, first-run tours off, CSS animations frozen (finished, or paused at 0 when infinite). At every step it takes a PNG of each and
hashes the computed style of EVERY element (all properties, custom properties included, plus `::before` / `::after`); any element whose
hash differs is fetched in full from both pages and diffed property by property. Then the same step again with the state changed:

* **routes**: `/`, `/games`, `/games/tiffin-centre`, `/leaderboard`, `/profile`, `/shop`, `/friends`, `/search`, `/help`, `/lobby/zz`
  (the lobby's `Solo` shell), `/admin`, `/play/tiffin-centre` (Tiffin's start screen; on the portrait phone its "turn your phone"
  gate);
* **scenarios**: `out` (no Worker: signed out, offline), `admin` (a staff account: `/admin` renders the console, the other pages
  signed in), `susp` (a suspended account: the full-page SuspendedScreen on `/` and `/profile`, the shell + suspended strip on `/help`),
  `install` (second visit + a `beforeinstallprompt`: the PWA install card is up);
* **states**: `page` as loaded; `strip` (a strip added to `.cj-strips`, as a live event / announcement / invite does: the page heads
  tighten up); `modal` (a synthetic online Sheet + ConfirmDialog, `.ho-modal`, opened on top: the cine overlay restyle on hub / lobby
  routes, the legacy look in the admin console and the game); `toast` (a toast in the hub toasts while the install card is up: they rise
  above it on narrow screens);
* **viewports**: 1536x864, 1280x720, 390x844 (phone, dpr 2, touch), 844x390 (landscape phone).

Files: `docs/people/shell-css/<viewport>/<scenario>-<route>-<state>.jpg` (before | after side by side; a third panel when any pixel
differs: the before image dimmed, pixels that differ by more than 24 levels in magenta, smaller differences in dark blue) and
`docs/people/shell-css/parity.json` (every pair: pixels that differ, elements whose computed style differs and in which properties,
`<html>`'s classes in each build).

**Result: 232 pairs. 210 have the same computed style for every element of the page. The other 22, and every pixel difference I looked
at, come from things that move or depend on load order by themselves, not from this change:**

| what differs | pairs | why it is not this change |
|---|---|---|
| `/shop`: `--cx-delay` on ~184 elements (and the `animation-delay`, `transform`, `opacity` it drives on 3-12 of them) | 21 (every `/shop` pair, all viewports) | the legendary items' sheen phase is seeded per instance from React's `useId` (`components/art/cosmetics.jsx`, `shinePhase(uidOf(useId()))`), a mount-order counter; the two builds' lazy chunks land in a different order, so the seeds differ. It only shifts where a moving sheen is in its loop. The before build differs from ITSELF the same way (A/A run below: 184 elements, `--cx-delay`, on the phone) |
| `/` on a phone, install scenario, `strip` state: `visibility` / `interactivity` on ~700 elements, `cj-home-slide.is-on` on another slide | 1 | the home hero carousel advanced one slide in one browser (its own timer, 3.6 s longer wait in this scenario) |
| `<head>`: the order of a preloaded `<link>` and a `<script>` | 3 (`/games/tiffin-centre`, landscape phone) | which lazy chunk the browser asked for first (the A/A run has it too, on the portrait phone) |
| pixels only (style identical), > 0.01 % of pixels off by > 24 levels | 25 | the home hero art and the game covers (animated art: the same build differs from itself by 50-80 % on `/` and 8 % on `/games`, A/A below), the logo's eyes, the leaderboard's tab strip scroll offset on the landscape phone (scrolled once at load to 50 or 67 px depending on load timing: both builds land on the same offset when loaded alike, 16 samples), the help search field's placeholder 1 px lower in one shot (did not reproduce in 3 re-runs) |
| pixels only, tiny (dark blue in the diff panel) | the remaining 54 | sub-pixel / dithering differences in blurred backdrops behind scrims and gradients (`backdrop-filter`, the ambient art) |

What the change could have broken, and the pairs that show it did not:

* html / body background: every hub page, the lobby, the suspended screen (`has-hub-app` on) and the game start screen (no flag, the
  game keeps its own background): identical.
* full-bleed leaderboard / profile / shop, no footer on the leaderboard: identical at all four sizes, signed out and signed in.
* page heads under a strip: every hub page in the `strip` state, including the suspended strip present at first paint on `/help`: identical.
* online Sheet / ConfirmDialog: cine restyle on hub routes and the lobby, legacy look kept in the admin console (`admin` / `/admin` /
  `modal`: the dialog stays square and brown in both builds) and on the game route: identical.
* toasts above the install card on phones and 900-1279 px: `install` / `toast`: identical.

**Noise baseline (A/A)**: the same harness with the BEFORE build on both sides (`--a` = `--b` = 5848; 1536x864 and 390x844,
scenarios `out` and `install`, 80 pairs; `docs/people/shell-css/parity-aa.json`): 30 pairs with some pixel difference, 11 with > 0.01 %
of pixels off by > 24 levels (the home hero: 50-85 % of the pixels, up to 60 % strongly; `/games/tiffin-centre`, `/search`, `/games`:
0.02 %), 3 pairs with style differences (`/shop` on the phone: `--cx-delay` on 184 elements and the sheen properties it drives, exactly
the A/B's `/shop` signature) and 3 with `<head>` order differences. The before build against itself shows the same kinds of difference as the A/B run: the shop's sheen
seeds, the `<head>` order, the moving home hero (in the A/B run it also happened to change slide once). The A/B run shows no other kind.

## Style recalculation in a Tiffin Centre shift (4x CPU throttle)

All on this laptop's real iGPU (headless Chrome, ANGLE D3D11), 1536x864 @ 1.25, tier `lite`, practice level 12 (six stations, six
spots) kept busy (the engine's bot acts every 1.5 s, the queue is refilled, rain and the festival forced on, HUD visible), CPU throttled
4x through DevTools, inside the machine-wide bench lock (`scripts/perf/lock.mjs`, via `matrix.mjs`). Builds: `before` = `people/base`,
`after` = this branch, both `vite build --sourcemap --minify false`, served by `vite preview` (5848 / 5849). `cpu-floor + shell-css` = the
`people/cpu-floor` branch with this branch's commit cherry-picked on top (a scratch worktree, 5850 / 5851), to see what is left after
both merges.

Wall-clock numbers on this machine are not usable: the same build ran at 1.3 fps in one run and 6.8 fps in the next (10+ agents share
the CPU and the GPU). So the comparison is made three ways, from the most to the least noisy.

### 1. The DevTools style-invalidation trace (`cpu-floor.mjs --trace 5`, copied unchanged from `people/cpu-floor`)

Two runs per build, interleaved in one lock hold (before, after, before, after). 5 s trace each:

| run | `StyleRecalc: HTML / BODY "Affected by :has()"` invalidations | style recalcs | thread ms per recalc | elements restyled | fps (wall, noise) |
|---|---|---|---|---|---|
| before 1 | **410** | 75 | 7.3 | 12 255 | 3.1 |
| after 1 | **0** | 20 | 10.9 | 1 713 | 4.7 |
| before 2 | **212** | 31 | 9.6 | 2 937 | 6.8 |
| after 2 | **0** | 82 | 6.4 | 12 002 | 1.3 |

Before, every counter the HUD rewrote (`OrderRail.jsx:154`, `StationsDock.jsx:160`) and every React insertion / deletion
(`insertOrAppendPlacementNode`, `commitDeletionEffectsOnFiber`) invalidated `<html>` and `<body>` ("Affected by :has()"). After, none
does: the whole-document re-match is gone. The recalc count and cost per recalc swing 3-4x between two runs of the SAME build, so this
trace cannot say how many milliseconds that was; the next two measurements can.

### 2. Thread time per DOM mutation, A/B in one page (`scripts/perf/shell-css-ab.mjs --mode micro`)

In ONE running Tiffin page (the after build, the shift playing), round robin over 8 rounds: variant `old` adds the two removed rules
(`html:has(.hub-app), body:has(.hub-app)`, the only ones of this change that can match on the game route) as a `<style>`, variant `new`
is the page as built. Each round: 600 times "replace a HUD text node + read a computed style" (one mutation + the recalc it causes),
timed in main-thread THREAD time (`Performance.getMetrics`, `threadTicks`: the CPU the main thread itself spent, not the time it waited
for a busy machine). The document is padded with hidden elements to show how each variant scales. Medians, microseconds per mutation:

| build | CPU | elements in the document | old (`:has()` rules) | new (`<html>` class) | the rules' cost |
|---|---|---|---|---|---|
| after (people/base + this) | 1x | 962 | 271 | 199 | **+72 us (+36 %)** |
| | 1x | 3 681 | 372 | 206 | +166 us |
| | 1x | 11 159 | 550 | 206 | +344 us |
| | 4x | 1 121 | 335 | 156 | +179 us |
| | 4x | 3 594 | 349 | 185 | +164 us |
| | 4x | 11 094 | 493 | 142 | +351 us |
| cpu-floor + this | 1x | 926 | 117 | 91 | **+26 us (+29 %)** |
| | 1x | 3 455 | 156 | 86 | +70 us |
| | 1x | 11 148 | 280 | 92 | +188 us |
| | 4x | 1 106 | 244 | 154 | +90 us |
| | 4x | 3 524 | 264 | 141 | +123 us |
| | 4x | 11 252 | 317 | 125 | +192 us |

(Thread time is the main thread's own CPU time; the 4x rows come out somewhat larger than the 1x ones (throttling suspends and resumes
the thread, which costs cache and scheduling), and on the clock each of their microseconds takes about four.) The new page's cost per
mutation is flat in the document size; the old rules add ~17-30 us per 1 000 elements to EVERY recalc that follows a DOM insertion or
removal. At the game's own size (~1 000 elements) that is **26-72 us of thread time per recalc at 1x (90-180 us in the 4x rows), i.e. ~0.1-0.7 ms
of a 4x-throttled frame per recalc**, and the HUD caused 10-20 such recalcs a second before cpu-floor's fixes (fewer after: it now rewrites text nodes in place).
On a hub page (2 000-2 700 elements, several `.hub-app:has()` rules) the saving per recalc should be larger (not measured).

### 3. The game as it plays, A/B in one page (`scripts/perf/shell-css-ab.mjs`, default mode)

Same page and variants, 6 rounds x 4 s of the busy shift per variant, thread time (medians):

| page | variant | recalcs / s | style thread ms / s | thread ms / recalc | fps (wall) |
|---|---|---|---|---|---|
| after | old | 10.7 | 57.8 | 6.5 | 6.0 |
| after | new | 6.1 | 42.3 | 7.4 | 3.1 |
| before (control: both variants have the rules) | old | 7.7 | 14.0 | 4.5 | 3.0 |
| before (control) | new | 7.6 | 24.7 | 5.9 | 6.8 |
| cpu-floor + this | old | 13.1 | 28.2 | 2.7 | 12.2 |
| cpu-floor + this | new | 13.4 | 26.2 | 2.1 | 13.2 |

The control (the same rules in both variants) differs by as much as the A/B does: at the frame level the effect is inside this
machine's noise. That fits measurement 2: a few tens of microseconds per recalc are a fraction of a percent of a 33 ms frame. **The
recalcs themselves stay expensive (2-7 ms of thread time each, 8-30 ms at 4x) for reasons that are not these rules**; see "Open issues".

Where the per-recalc cost does NOT come from: the same micro with its span directly under `<body>` instead of inside the HUD
(`--where body`, after build, 1x): new 219 us, old 277 us at 972 elements; new 218 us, old 613 us at 11 139. So the ~90-220 us that
even a one-text-node recalc costs in the game page is not the HUD's container or its own `:has()` rules; it is a document-wide
fixed cost per recalc (see "Open issues").

## Tests

* `src/components/shell/docFlags.test.js` (16 tests): counted holds (two owners, an overlapping remount, a release called twice,
  independent flags, no DOM), `<html>` written only when a flag really turns on or off, the hook holds from a layout effect and
  releases on cleanup (`on = false` holds nothing), Chrome's `:empty` (an empty text node and a comment are empty, a space is not),
  `stripsShowing` against every case of the old selector, and `stripsFlagRef` following a slot through its observer (a strip mounts, an
  invite fills the notice slot, the bar goes, the slot empties) plus "already showing at mount sets the flag at once".
* `src/styles/has-anchors.test.js` (4 tests): no `:has()` anchored on `html` / `body` / `:root` / `.hub-app` in any stylesheet under
  `src/styles/` (fails on the old `cine.css` and `leaderboard.css`: checked by restoring them), every flag in `DOC_FLAGS` is read by a
  stylesheet and the stylesheets read no shell flag that `DOC_FLAGS` does not set.
* Full suite from PowerShell (`$env:CI=1; npx vitest run`): **481 files, 8 275 tests, all pass**.
* In the browser, the parity run records `<html>`'s classes at every step (see `parity.json`): `has-hub-app` on every hub page, the lobby
  (`/lobby/zz`, the `Solo` shell) and the suspended screen; nothing on `/play/tiffin-centre`; `has-adm` (and no `has-hub-app`) in the
  admin console reached with a mocked staff account; `has-cj-lb` / `has-cj-pro` / `has-cj-shop` on their pages only; `has-cj-strips`
  as soon as a strip is in the slot (including the suspended strip on `/help`, there at first paint); `has-cj-ov-install` while the
  install card is up.

## Open issues (honest)

* **The honest size of the win.** The old `html` / `body` `:has()` rules cost 26-72 us of main-thread thread time per DOM mutation +
  recalc at the game's DOM size (~1 000 elements), growing ~17-30 us per 1 000 elements; they were not the 9-38 ms per recalc that
  cpu-floor's report attributes to them. That report measured the cost of each whole recalc (2-11 ms of thread time, ~8-40 ms at 4x)
  and named these rules as the reason; with the rules gone (trace: zero html / body invalidations) a recalc in the shift still costs
  2-7 ms of thread time. The change removes a cost that grows with the page and a whole class of invalidations, but by itself it does
  not move the 4x frame rate measurably on this machine. The recalc cost itself is the next thing to look at (below).
* **A minimal style recalc in the Tiffin page costs ~90-220 us of thread time** (one text node replaced + a style read, `new` variant,
  span in the HUD or under `<body>`; ~90 us on the cpu-floor build, ~200 us on base), i.e. 0.4-0.9 ms at 4x, before any element is
  really restyled. Suspects, not measured: the size of the global stylesheet on the game route (every hub stylesheet stays loaded after
  a hub visit), rules whose rightmost compound has no class / id / tag (they are checked against every restyled element), the hundreds of
  custom properties on `:root` that every element inherits, and the game CSS's own `:has()` rules with universal arguments
  (`.tc-hud-chip-meta:not(:has(> *))`), which make Chrome walk up from EVERY inserted node. Owners: cpu-floor (`ui/hud/**`) and
  perf-floor; `scripts/perf/shell-css-ab.mjs --mode micro` is the tool to A/B any of these in one page (`--rule` takes any CSS).
* **Root-anchored `:has()` left in game CSS (not this stream's files, `src/games/**` was off limits):**
  * Autowala `ui/hud/land.css:266,268`: `.aw[data-aw-layout$='-land']:has(.aw-quest-coach) .aw-sub` and
    `.aw[data-aw-layout$='-land']:has(.aw-sub, .aw-quest-coach) .aw-drift` are anchored on `.aw`, the whole game: in the landscape-phone
    layouts every node inserted anywhere in the game re-matches `.aw` against the game's DOM. Same fix as here: the HUD sets
    `data-aw-coach` / `data-aw-sub` on `.aw`.
  * Tiffin `ui/hud/hud.css:181`: `.tc:has(.tc-hud--has-leave) .tc-leave`, anchored on the game root `.tc`. Inert today (nothing renders
    `.tc-leave`, so it is never evaluated); delete it, or set a class on `.tc` if the co-op glue ever renders a `.tc-leave`.
  * Tiffin `ui/hud/hud.css:188`: `.tc-hud-railbox:has(.tc-hud-rail-empty) .tc-hud-railwire`, anchored on the order rail box, whose
    subtree holds the counters the frame bus rewrites: the trace shows `ScheduleStyle: SECTION.tc-hud-railbox pseudo has` 100 times in
    5 s on base and 26 on the after build. A `tc-hud-railbox--empty` class from `OrderRail` would end it.
  `src/styles/has-anchors.test.js` only scans `src/styles/`; point it at `src/games/` once those are fixed.
* **A theoretical difference**: if a page that holds a flag were hidden by a Suspense boundary AFTER it mounted (a lazy child loading
  outside a transition), React 19 runs its layout-effect cleanups while it is hidden, so the flag drops while `:has()` would have kept
  matching the hidden element. None of the three flag pages loads a lazy child, and route changes are transitions (the old page stays
  up until the new one is ready), so it does not happen today.
* **Not measured**: Safari's and Firefox's `:has()` invalidation (the rules are gone in every engine, so there is nothing to regress
  there), a real low-end laptop, the hub pages' frame cost (the micro A/B is written for the game page).
* Measurement noise: wall-clock fps on this machine swung 1.3-6.8 between two runs of the same build; the micro numbers are medians of
  8 interleaved rounds in one page, in thread time.
