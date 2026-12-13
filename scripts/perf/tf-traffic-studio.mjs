// Screenshots of the traffic garage (tf-traffic-studio.html, needs the Vite DEV server as --base: it imports the source modules).
//   node scripts/perf/tf-traffic-studio.mjs --base http://127.0.0.1:5818 --port 9824 --out docs/people/traffic --views three,side --details 0,1,2 [--night] [--gpu]
// SwiftShader by default (a picture, not a measurement: no GPU, no bench lock).
import path from 'node:path';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const base = args.base || 'http://127.0.0.1:5818';
const port = +(args.port || 9824);
const out = String(args.out || 'docs/people/traffic');
const views = String(args.views || 'three').split(',');
const details = String(args.details || '0,1,2').split(',').map(Number);
const nights = args.night ? [0, 1] : [0];
const W = +(args.w || 1600);
const H = +(args.h || 640);

const c = await launch({ port, w: W, h: H, gl: args.gpu ? GPU_FLAGS : SOFT_FLAGS });
try {
  await c.viewport(W, H, 1, false);
  for (const view of views) {
    for (const d of details) {
      for (const n of nights) {
        await c.goto(`${base}/scripts/perf/tf-traffic-studio.html?detail=${d}&night=${n}&view=${view}${args.stop ? '&stop=1' : ''}`);
        await c.waitFor('!!(window.__studio && window.__studio.done)', 120000);
        await c.sleep(300);
        const info = await c.ev('window.__studio');
        const file = path.join(out, `garage-${view}-d${d}${n ? '-night' : ''}${args.stop ? '-stopped' : ''}.jpg`);
        await c.shot(file, { jpeg: true, quality: 80 });
        console.log(file, JSON.stringify(info));
      }
    }
  }
  if (c.logs.length) console.log(c.logs.slice(0, 10).join('\n'));
} finally {
  c.close();
}
process.exit(0);
