import {describe,expect,it} from 'vitest';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {readTags} from '../../../vendor/iron-warrior/aegis/src/iron-music.js';

const folder='public/iron-warrior/music/';
const catalog=JSON.parse(readFileSync(folder+'tracks.json','utf8'));
const bytes=text=>[...new TextEncoder().encode(text)];

describe('Iron Warrior track list',()=>{
  it('describes every bundled song and states where it comes from',()=>{
    expect(catalog.tracks.length).toBeGreaterThanOrEqual(4);
    expect(new Set(catalog.tracks.map(t=>t.id)).size).toBe(catalog.tracks.length);
    for(const t of catalog.tracks){
      expect(t.title&&t.artist&&t.license,t.id).toBeTruthy();
      expect(t.seconds,t.id).toBeGreaterThan(60);
      expect(existsSync(folder+t.file),t.file).toBe(true);
      expect(statSync(folder+t.file).size,t.file).toBeLessThan(2.5e6);
    }
  });
  it('lists the Spotify songs by track id only, with no file behind them',()=>{
    expect(catalog.spotify).toHaveLength(7);
    for(const t of catalog.spotify){
      expect(t.id,t.title).toMatch(/^[A-Za-z0-9]{22}$/);
      expect(t).not.toHaveProperty('file');
    }
  });
});

describe('readTags',()=>{
  const frame=(id,body)=>[...bytes(id),0,0,body.length>>8,body.length&255,0,0,...body];
  const tag=frames=>new Uint8Array([...bytes('ID3'),3,0,0,0,0,frames.length>>7,frames.length&127,...frames]).buffer;
  it('reads title and artist in Latin-1, UTF-8 and UTF-16',()=>{
    const wide=[1,0xff,0xfe,...[...'Zürich'].flatMap(c=>[c.charCodeAt(0),0])];
    expect(readTags(tag([...frame('TIT2',wide),...frame('TPE1',[0,0x42,0xf6])]),'x.mp3')).toMatchObject({title:'Zürich',artist:'Bö'});
    expect(readTags(tag(frame('TIT2',[3,...bytes('Étude')])),'x.mp3').title).toBe('Étude');
  });
  it('falls back to the file name',()=>{
    expect(readTags(new ArrayBuffer(0),'03 - Some Band - My_Song.flac')).toEqual({artist:'Some Band',title:'My Song'});
    expect(readTags(new ArrayBuffer(4),'99 Problems.mp3').title).toBe('99 Problems');
  });
  it('survives a damaged tag',()=>{
    const broken=new Uint8Array([...bytes('ID3'),3,0,0,127,127,127,127,...bytes('TIT2'),0xff,0xff,0xff,0xff,0,0,3,65]).buffer;
    expect(readTags(broken,'Safe.mp3')).toEqual({title:'Safe'});
  });
});
