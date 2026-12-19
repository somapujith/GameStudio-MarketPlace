// STAND-IN (lead) until the WORLD agent replaces it with the painted look. Keep the API (ARCHITECTURE.md "Rendering").
import * as THREE from 'three';

export function createMaterials({ quality = 'medium' } = {}) {
  const cache = new Map();
  const get = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };
  return {
    quality,
    paint: ({ color = '#ffce94', emissive = null } = {}) =>
      get(`p:${color}:${emissive}`, () => new THREE.MeshLambertMaterial({ color, emissive: emissive || '#000000' })),
    glow: (color = '#ffe998') => get(`g:${color}`, () => new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })),
    line: (color = '#ffce94') => get(`l:${color}`, () => new THREE.LineBasicMaterial({ color })),
    ground: (realm = 'paataala') => get(`ground:${realm}`, () => new THREE.MeshLambertMaterial({ color: realm === 'hall' ? '#2a2333' : realm === 'svarga' ? '#e8d6e6' : realm === 'mahatala' ? '#2f6f74' : '#5a3d5c' })),
    dispose() {
      for (const m of cache.values()) m.dispose();
      cache.clear();
    },
  };
}
