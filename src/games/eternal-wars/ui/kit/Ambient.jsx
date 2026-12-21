// <Ambient preset="title" giver="agni" tier="medium" reduced={false} /> (UI motion): the living layer behind a menu or a scene card,
// one canvas, flat painted particles (kit/ambient.js). Place it inside a positioned container, under the panels. Costs: one 2D canvas
// at <= 1.5x pixel ratio, a few dozen tiny paths a frame; on the low tier it draws at 30 fps. Nothing on reduced motion.
import { useEffect, useRef } from 'react';
import { TONES, createField, fadeOf, groupsFor, stepField } from './ambient.js';
import './ink.css';

const TAU = Math.PI * 2;

function drawSoul(g, p, pal, a) {
  const s = p.size;
  const t = p.age;
  const d = p.dir;
  g.save();
  g.translate(p.x, p.y + Math.sin(t * 0.9 + p.phase) * s * 0.06);
  g.scale(d, 1);
  g.rotate(Math.sin(t * 0.6 + p.phase) * 0.05);
  // the shroud: a hooded head, shoulders, a body that thins into a tail streaming behind (-x)
  const wave = (k) => Math.sin(t * 1.6 + p.phase + k) * s * 0.08;
  const body = new Path2D();
  body.moveTo(0, -s * 0.5);
  body.bezierCurveTo(s * 0.26, -s * 0.5, s * 0.32, -s * 0.2, s * 0.26, s * 0.05);
  body.bezierCurveTo(s * 0.2, s * 0.32, -s * 0.2, s * 0.42 + wave(0), -s * 0.62, s * 0.34 + wave(1));
  body.bezierCurveTo(-s * 0.95, s * 0.28 + wave(2), -s * 1.25, s * 0.2 + wave(3), -s * 1.5, s * 0.24 + wave(4));
  body.bezierCurveTo(-s * 1.1, s * 0.06 + wave(3), -s * 0.6, s * 0.02 + wave(2), -s * 0.3, -s * 0.06);
  body.bezierCurveTo(-s * 0.32, -s * 0.36, -s * 0.18, -s * 0.5, 0, -s * 0.5);
  g.globalAlpha = 0.13 * a;
  g.fillStyle = pal[2];
  g.fill(body);
  // a lighter band down the front (painted light, hard edged)
  g.globalAlpha = 0.1 * a;
  g.fillStyle = pal[0];
  g.beginPath();
  g.ellipse(s * 0.08, -s * 0.12, s * 0.13, s * 0.3, 0.2, 0, TAU);
  g.fill();
  // the dark hollow of the face under the hood
  g.globalAlpha = 0.16 * a;
  g.fillStyle = pal[4];
  g.beginPath();
  g.ellipse(s * 0.1, -s * 0.24, s * 0.07, s * 0.1, 0.25, 0, TAU);
  g.fill();
  // a faint ink rim
  g.globalAlpha = 0.12 * a;
  g.strokeStyle = pal[3];
  g.lineWidth = 1.2;
  g.stroke(body);
  g.restore();
}

function drawParticle(g, p) {
  const pal = TONES[p.tone] || TONES.gold;
  const a = fadeOf(p);
  if (a <= 0.01) return;
  const u = p.age / p.life;
  switch (p.kind) {
    case 'soul':
      drawSoul(g, p, pal, a);
      return;
    case 'ember': {
      const c = pal[Math.min(4, 1 + Math.floor(u * 4))];
      g.globalAlpha = a;
      g.fillStyle = c;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (1 - u * 0.4), 0, TAU);
      g.fill();
      if (u < 0.45) {
        g.fillStyle = pal[0];
        g.beginPath();
        g.arc(p.x - p.size * 0.15, p.y - p.size * 0.15, p.size * 0.45, 0, TAU);
        g.fill();
      }
      return;
    }
    case 'ash': {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.age * p.spin);
      g.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(p.age * 1.9 + p.phase)));
      g.globalAlpha = 0.6 * a;
      g.fillStyle = pal[Math.floor(p.phase) % 3 + 1];
      g.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
      g.restore();
      return;
    }
    case 'spark': {
      if (Math.sin(p.age * 47 + p.phase * 9) < -0.6) return; // flicker: off for a frame now and then
      g.globalAlpha = a;
      g.strokeStyle = pal[u < 0.5 ? 0 : 1];
      g.lineWidth = p.size * 0.7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
      g.stroke();
      return;
    }
    case 'bubble': {
      g.globalAlpha = 0.75 * a;
      g.strokeStyle = pal[1];
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(p.x, p.y, p.size, 0, TAU);
      g.stroke();
      g.fillStyle = pal[0];
      g.beginPath();
      g.arc(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.28, 0, TAU);
      g.fill();
      return;
    }
    case 'curl': {
      g.globalAlpha = Math.min(0.2, 0.07 * (p.scale || 1) ** 1.6) * a; // bigger curls read as smoke, still flat
      g.fillStyle = pal[2];
      const s = p.size * (0.7 + u * 0.8);
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.arc(p.x + Math.cos(p.phase + k * 2.1 + p.age) * s * 0.4, p.y + Math.sin(p.phase + k * 2.1) * s * 0.3, s * (0.55 + k * 0.12), 0, TAU);
        g.fill();
      }
      return;
    }
    default: {
      g.globalAlpha = 0.55 * a;
      g.fillStyle = pal[1];
      g.beginPath();
      g.arc(p.x, p.y, p.size, 0, TAU);
      g.fill();
    }
  }
}

export default function Ambient({ preset = 'menu', giver = null, tier = 'medium', reduced = false, seed = 7, className = '', style }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || reduced || typeof window === 'undefined') return undefined;
    const g = cv.getContext('2d');
    if (!g) return undefined;
    const groups = groupsFor(preset, { tier, giver, reduced });
    if (!groups.length) return undefined;
    let field = null;
    let w = 0;
    let h = 0;
    const size = () => {
      const rect = cv.getBoundingClientRect();
      const dpr = Math.min(tier === 'low' ? 1 : 1.5, window.devicePixelRatio || 1); // the low tier draws the world at ratio 1 too
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!field) field = createField(groups, w, h, seed);
      else {
        field.w = w;
        field.h = h;
      }
    };
    size();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(size) : null;
    ro?.observe(cv);
    const every = tier === 'low' ? 2 : 1;
    let raf = 0;
    let last = 0;
    let n = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (++n % every) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      stepField(field, dt);
      g.clearRect(0, 0, w, h);
      for (const p of field.parts) drawParticle(g, p);
      g.globalAlpha = 1;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [preset, giver, tier, reduced, seed]);
  if (reduced) return null;
  return <canvas ref={ref} aria-hidden="true" className={`ew-ambient ${className}`} style={style} />;
}
