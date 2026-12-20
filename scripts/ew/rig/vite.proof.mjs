// Eternal Wars (RIG): the dev server with the rig exports swapped in, without touching public/models. Requests for
// /models/eternal-wars/<kind>.glb are served from the first of EW_RIG_MODELS (';'-separated dirs, default the rigs' export folder)
// that holds <kind>.glb; everything else is the normal app (vite.config.js).
//   npx vite --config scripts/ew/rig/vite.proof.mjs --port 5341 --strictPort --host 127.0.0.1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import base from '../../../vite.config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dirs = (process.env.EW_RIG_MODELS || 'A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/rigs/export').split(';').filter(Boolean);

function rigModels() {
  return {
    name: 'ew-rig-models',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/models\/eternal-wars\/([a-z]+)\.glb(?:\?.*)?$/.exec(req.url || '');
        const file = m && dirs.map((d) => path.join(d, `${m[1]}.glb`)).find((f) => fs.existsSync(f));
        if (!file) return next();
        res.setHeader('Content-Type', 'model/gltf-binary');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-EW-Rig', file);
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig(async (env) => {
  const b = typeof base === 'function' ? await base(env) : base;
  return mergeConfig(b, { root, plugins: [rigModels()] });
});
