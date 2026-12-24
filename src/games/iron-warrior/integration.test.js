import {describe,it,expect,beforeAll} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import manifest from './manifest.js';
import catalog from './suit-catalog.json';
import music from './music-catalog.json';
import {getGame} from '../registry.js';

const root=process.cwd();
describe('Iron Warrior integration',()=>{
  // Generated runtime files are intentionally ignored. A clean checkout must
  // build them before testing its actual CSP-compatible output.
  beforeAll(()=>{execFileSync(process.execPath,['scripts/iron-warrior/build.mjs'],{cwd:root,stdio:'pipe'});},30000);
  it('registers a playable solo game with a lazy screen and the requested name',()=>{
    expect(getGame('iron-warrior')).toBe(manifest);
    expect(manifest.name).toBe('Iron Warrior');
    expect(manifest.solo).toBe(true);
    expect(manifest.loaders.soloGame).toBeTypeOf('function');
    expect(manifest.modes.friends).toBe(false);
  });
  it('provides each of the thirteen supplied armor files as a complete, hostable GLB',()=>{
    expect(catalog).toHaveLength(13);
    expect(new Set(catalog.map(s=>s.id)).size).toBe(13);
    for(const suit of catalog){
      const buffer=fs.readFileSync(path.join(root,'public/iron-warrior/suits',suit.id+'.glb'));
      expect(buffer.readUInt32LE(0),suit.id).toBe(0x46546c67);
      expect(buffer.readUInt32LE(4),suit.id).toBe(2);
      expect(buffer.readUInt32LE(8),suit.id).toBe(buffer.length);
      expect(buffer.length,suit.id).toBeLessThan(25*1024*1024);
      const gltf=JSON.parse(buffer.subarray(20,20+buffer.readUInt32LE(12)).toString());
      expect(gltf.asset.extras.source,suit.id).toContain(suit.sourceId);
      expect(gltf.meshes.length,suit.id).toBeGreaterThan(0);
      // The existing CSP can decode these without enabling WebAssembly eval.
      expect(gltf.extensionsRequired||[],suit.id).not.toContain('EXT_meshopt_compression');
      expect(gltf.extensionsRequired||[],suit.id).not.toContain('KHR_draco_mesh_compression');
      expect((gltf.buffers||[]).every(b=>!b.uri||b.uri.startsWith('data:')),suit.id).toBe(true);
      expect(fs.statSync(path.join(root,'public/iron-warrior/thumbnails',suit.id+'.jpg')).size).toBeGreaterThan(100);
    }
  });
  it('retains the model authors and source licenses for every selectable suit',()=>{
    const credits=JSON.parse(fs.readFileSync(path.join(root,'public/iron-warrior/suit-credits.json')));
    expect(credits.map(c=>c.id)).toEqual(catalog.map(s=>s.id));
    for(const item of credits){expect(item.author).toBeTruthy();expect(item.license).toContain('CC-BY-4.0');expect(item.source).toMatch(/^https:\/\/sketchfab.com\//);}
  });
  it('ships the two requested local recordings unchanged',()=>{
    const hashes=['9dba1a54507757128f8c41bb87d3d3621dbffbc4fcc4caafe6c6e9c289e97721','72d00cd874e47b073427f53fe4783263f43086e31a9633f6de33d11443dbb66b'];
    expect(music).toHaveLength(2);
    music.forEach((track,i)=>{
      const data=fs.readFileSync(path.join(root,'public/iron-warrior/music',track.file));
      expect(createHash('sha256').update(data).digest('hex')).toBe(hashes[i]);
      expect(data.length).toBeLessThan(25*1024*1024);
    });
  });
  it('provides a populated cover, wide backdrop and six gallery images',()=>{
    expect(manifest.gallery).toHaveLength(6);
    for(const src of [manifest.art.poster.src,manifest.art.backdrop.src,...manifest.gallery.map(g=>g.src)]){
      const data=fs.readFileSync(path.join(root,'public',src));
      expect(data.subarray(1,4).toString()).toBe('PNG');
      expect(data.length).toBeGreaterThan(20000);
    }
  });
  it('builds an external-script game page with the required AEGIS attribution',()=>{
    const html=fs.readFileSync(path.join(root,'public/iron-warrior/index.html'),'utf8');
    const scripts=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.some(m=>/src="\.\/runtime\.js"/.test(m[1]))).toBe(true);
    for(const script of scripts)if(!/type="(?:text\/plain|application\/json)"/.test(script[1]))expect(script[2].trim()).toBe('');
    expect(html).toContain('https://github.com/Mnilax/aegis');
    expect(html).toContain('https://x.com/mnilax');
    expect(html).toContain('id="iw-credits-dialog"');
  });
});
