// Static server for public/ (or another folder: an older build to compare with) on a free port, plus in-memory extra files. Used by the dev capture tools.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.glb':'model/gltf-binary','.mp3':'audio/mpeg','.ogg':'audio/ogg','.m4a':'audio/mp4','.txt':'text/plain'};
export async function serve(extra={},pub=path.join(root,'public')){
  let sent=0;
  const server=http.createServer((q,s)=>{
    const u=decodeURIComponent(q.url.split('?')[0]);
    s.setHeader('content-type',types[path.extname(u)]||'application/octet-stream');
    if(extra[u]!=null)return s.end(extra[u]);
    const f=path.join(pub,u);
    if(!f.startsWith(pub)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.statusCode=404;return s.end();}
    const size=fs.statSync(f).size;sent+=size;const range=/bytes=(\d+)-(\d*)/.exec(q.headers.range||'');
    s.setHeader('accept-ranges','bytes');
    if(range){const a=+range[1],b=range[2]?+range[2]:size-1;s.writeHead(206,{'content-range':`bytes ${a}-${b}/${size}`,'content-length':b-a+1});return fs.createReadStream(f,{start:a,end:b}).pipe(s);}
    fs.createReadStream(f).pipe(s);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return {server,sent:()=>sent,url:`http://127.0.0.1:${server.address().port}`};
}
