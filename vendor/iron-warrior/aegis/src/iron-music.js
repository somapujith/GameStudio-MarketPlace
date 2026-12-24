// The record player at the bottom right: bundled tracks, the player's own files and Spotify's official embed.
// One <audio> element feeds the game's master bus, so the mute key and the master volume cover music too.
const SPOTIFY='https://open.spotify.com';
const STORE='iron-warrior:music';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const clock=s=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'–:––';

/** Title, artist and cover from an ID3v2 tag; anything missing falls back to an "Artist - Title" file name. */
export function readTags(buffer,name=''){
  const out={},b=new Uint8Array(buffer);
  const base=name.replace(/\.[^.]+$/,'').replace(/_/g,' ').replace(/^\d{1,3}\s*[.-]\s*(?=\D)/,'').trim();
  const cut=base.indexOf(' - ');
  if(cut>0){out.artist=base.slice(0,cut).trim();out.title=base.slice(cut+3).trim();}else out.title=base||'Untitled';
  if(b.length<20||b[0]!==73||b[1]!==68||b[2]!==51||b[3]<3||b[3]>4)return out;
  const safe=i=>b[i]<<21|b[i+1]<<14|b[i+2]<<7|b[i+3],plain=i=>(b[i]<<24|b[i+1]<<16|b[i+2]<<8|b[i+3])>>>0;
  const end=Math.min(b.length,10+safe(6));
  let i=10;
  if(b[5]&64)i+=b[3]===4?safe(10):plain(10)+4;
  while(i+10<end&&b[i]){
    const id=String.fromCharCode(...b.subarray(i,i+4)),size=b[3]===4?safe(i+4):plain(i+4),at=i+10;
    if(!size||at+size>end)break;
    const body=b.subarray(at,at+size);
    if(id==='TIT2'||id==='TPE1'){
      const kind=['windows-1252','utf-16','utf-16be','utf-8'][body[0]]||'utf-8';
      const text=new TextDecoder(kind).decode(body.subarray(1)).split('\0').filter(Boolean).join(', ').trim();
      if(text)out[id==='TIT2'?'title':'artist']=text;
    }else if(id==='APIC'&&!out.cover){
      let j=1;while(j<body.length&&body[j])j++;
      const type=String.fromCharCode(...body.subarray(1,j));j+=2;
      if(body[0]===1||body[0]===2){while(j+1<body.length&&(body[j]||body[j+1]))j+=2;j+=2;}
      else{while(j<body.length&&body[j])j++;j++;}
      if(/^image\/(jpe?g|png|webp)$/.test(type)&&body.length-j>64)out.cover=new Blob([body.slice(j)],{type});
    }
    i=at+size;
  }
  return out;
}

/** Songs the player adds stay in this browser's IndexedDB. */
const shelf={
  open(){
    return this.db||=new Promise((ok,no)=>{
      const r=indexedDB.open('iron-warrior-music',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('songs',{keyPath:'id'});
      r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
    });
  },
  async run(mode,work){
    const tx=(await this.open()).transaction('songs',mode),request=work(tx.objectStore('songs'));
    return new Promise((ok,no)=>{tx.oncomplete=()=>ok(request.result);tx.onerror=tx.onabort=()=>no(tx.error);});
  },
  all(){return this.run('readonly',s=>s.getAll());},
  put(song){return this.run('readwrite',s=>s.put(song));},
  remove(id){return this.run('readwrite',s=>s.delete(id));}
};

function hue(text){let h=7;for(const c of text)h=h*31+c.charCodeAt(0)>>>0;return h%360;}

/** Paper label, drawn once per song. */
function drawLabel(g,song,r,cover){
  const {art='bands',ink,paper}=song.label||{},h=hue(song.title+song.artist);
  g.save();g.beginPath();g.arc(0,0,r,0,7);g.clip();
  g.fillStyle=paper||`hsl(${h} 34% 34%)`;g.fillRect(-r,-r,r*2,r*2);
  g.strokeStyle=g.fillStyle=ink||`hsl(${h} 42% 82%)`;g.lineWidth=r*.07;
  if(cover){const k=Math.max(2*r/cover.width,2*r/cover.height);g.drawImage(cover,-cover.width*k/2,-cover.height*k/2,cover.width*k,cover.height*k);}
  else if(art==='rays')for(let i=0;i<14;i++){g.beginPath();g.moveTo(0,0);g.arc(0,0,r,i*Math.PI/7,i*Math.PI/7+.2);g.fill();}
  else if(art==='core')for(let i=0;i<9;i++){g.beginPath();g.arc(0,0,r*.68,i*.698+.09,i*.698+.55);g.lineWidth=r*.24;g.stroke();}
  else if(art==='grid')for(let i=-4;i<5;i++){g.fillRect(i*r*.24,-r,r*.05,r*2);if(i>0)g.fillRect(-r,i*r*.24,r*2,r*.05);}
  else if(art==='chevron')for(let i=-2;i<4;i++){g.beginPath();g.moveTo(-r,i*r*.5+r*.35);g.lineTo(0,i*r*.5-r*.35);g.lineTo(r,i*r*.5+r*.35);g.lineWidth=r*.17;g.stroke();}
  else if(art==='skyline')[.5,.8,.35,.95,.6,1.1,.45,.75].forEach((t,i)=>g.fillRect((i/4-1)*r+r*.03,r*.75-t*r,r*.19,r*2));
  else{g.fillRect(-r,-r*.62,r*2,r*.2);g.fillRect(-r,-r*.28,r*2,r*.07);g.fillRect(-r,r*.42,r*.95,r*.12);}
  g.restore();
  g.strokeStyle='#0006';g.lineWidth=r*.05;g.beginPath();g.arc(0,0,r*.97,0,7);g.stroke();
}

/** The turntable: disc, fixed light, tonearm and the ring of level ticks. State lives here, drawing allocates nothing. */
function turntable(canvas,still){
  const g=canvas.getContext('2d'),disc=document.createElement('canvas'),light=document.createElement('canvas'),TICKS=72;
  const levels=new Float32Array(TICKS/2+1);
  let S=0,R=0,cx=0,cy=0,song=null,cover=null,angle=0,speed=0,lift=1,swing=0;
  const L=.571,D=Math.hypot(.445,.35);
  function build(){
    if(!S||!song)return;
    const d=disc.getContext('2d'),q=Math.ceil(R)*2+2;
    disc.width=disc.height=light.width=light.height=q;
    d.translate(q/2,q/2);
    d.fillStyle='#0c0d0f';d.beginPath();d.arc(0,0,R,0,7);d.fill();
    let n=song.title.length*7919+13;
    for(let r=R*.45;r<R*.965;r+=Math.max(.8,R/64)){
      n=n*16807%2147483647;
      const gap=Math.abs(r/R-.62)<.012||Math.abs(r/R-.8)<.012;
      d.strokeStyle=gap?'#030304':`rgba(196,210,222,${.05+.11*(n%100)/100})`;d.lineWidth=gap?R/38:R/95;
      d.beginPath();d.arc(0,0,r,0,7);d.stroke();
      if(n%5===0){d.strokeStyle='#dfe9f02e';d.beginPath();d.arc(0,0,r,n%628/100,n%628/100+.5);d.stroke();}
    }
    d.strokeStyle='#aebbc555';d.lineWidth=R/45;d.beginPath();d.arc(0,0,R*.982,0,7);d.stroke();
    drawLabel(d,song,R*.4,cover);
    const l=light.getContext('2d');
    l.translate(q/2,q/2);
    if(l.createConicGradient)for(const [at,width,color] of [[-.95,.34,'214,232,244'],[2.19,.3,'214,232,244'],[.42,.2,'232,190,130'],[3.56,.18,'232,190,130']]){
      const c=l.createConicGradient(at-width,0,0),a=color[2]==='4'?.5:.2;
      c.addColorStop(0,`rgba(${color},0)`);c.addColorStop(width/6.2832,`rgba(${color},${a})`);c.addColorStop(2*width/6.2832,`rgba(${color},0)`);c.addColorStop(1,`rgba(${color},0)`);
      l.fillStyle=c;l.beginPath();l.arc(0,0,R*.96,0,7);l.arc(0,0,R*.42,0,7,true);l.fill();
    }
  }
  function draw(){
    if(!S||!song)return;
    g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,S,S);
    g.fillStyle='#04070ab8';g.beginPath();g.arc(cx,cy,R*1.06,0,7);g.fill();
    g.lineWidth=Math.max(1,S/150);g.strokeStyle='#a9bcc766';g.beginPath();
    for(let i=0;i<TICKS;i++){
      const a=i/TICKS*6.2832-1.5708,s=Math.sin(a),c=Math.cos(a),r=R*1.09,e=r+S*(i%6?.012:.022);
      g.moveTo(cx+c*r,cy+s*r);g.lineTo(cx+c*e,cy+s*e);
    }
    g.stroke();
    g.strokeStyle='#e8c489';g.beginPath();
    for(let i=0;i<TICKS;i++){
      const v=levels[i<=TICKS/2?i:TICKS-i];if(v<.05)continue;
      const a=i/TICKS*6.2832+1.5708,s=Math.sin(a),c=Math.cos(a),r=R*1.09,e=r+S*.055*v;
      g.moveTo(cx+c*r,cy+s*r);g.lineTo(cx+c*e,cy+s*e);
    }
    g.stroke();
    // A real pressing is never quite flat: the reflection rocks a little once per turn.
    g.translate(cx,cy);g.rotate(angle);g.drawImage(disc,-disc.width/2,-disc.height/2);
    g.rotate(-angle+.055*Math.sin(angle));g.globalAlpha=.82+.18*Math.sin(angle*2+1);g.drawImage(light,-light.width/2,-light.height/2);g.globalAlpha=1;
    g.setTransform(1,0,0,1,0,0);
    g.fillStyle='#c9d2d8';g.beginPath();g.arc(cx,cy,R*.045,0,7);g.fill();
    const px=.9*S,py=.17*S,turn=Math.atan2(cy-py,cx-px)-swing,rise=lift*S*.02;
    for(let pass=0;pass<2;pass++){
      const o=pass?0:S*.012+rise,shade=!pass;
      const x=px+o,y=py+o-(pass?rise*.6:0),c=Math.cos(turn),s=Math.sin(turn),tip=L*S;
      g.lineCap='round';
      g.strokeStyle=shade?'#0007':'#cdd6dc';g.lineWidth=S*.019;g.beginPath();g.moveTo(x-c*S*.055,y-s*S*.055);g.lineTo(x+c*tip*.86,y+s*tip*.86);g.stroke();
      g.strokeStyle=shade?'#0007':'#5e6a72';g.lineWidth=S*.05;g.beginPath();g.moveTo(x-c*S*.068,y-s*S*.068);g.lineTo(x-c*S*.045,y-s*S*.045);g.stroke();
      const bend=turn+.36,hx=x+c*tip*.86,hy=y+s*tip*.86;
      g.strokeStyle=shade?'#0007':'#e3b46a';g.lineWidth=S*.034;g.beginPath();g.moveTo(hx,hy);g.lineTo(hx+Math.cos(bend)*S*.05,hy+Math.sin(bend)*S*.05);g.stroke();
      if(pass){g.fillStyle='#27313a';g.strokeStyle='#aab7c0';g.lineWidth=S*.012;g.beginPath();g.arc(px,py,S*.037,0,7);g.fill();g.stroke();}
    }
  }
  /** Arm angle that puts the needle at the groove for this moment of the song. */
  function groove(progress){const r=.37*(.93-.44*clamp(progress));return Math.acos(clamp((L*L+D*D-r*r)/(2*L*D),-1,1));}
  return {
    get speed(){return speed;},get settled(){return speed<.004&&lift>.995;},levels,build,draw,
    size(){
      const next=Math.round(canvas.clientWidth*Math.min(2,devicePixelRatio||1));
      if(!next||next===S)return;
      S=canvas.width=canvas.height=next;R=.37*S;cx=.455*S;cy=.52*S;build();draw();
    },
    load(next,art){song=next;cover=art||null;build();},
    /** on: motor running. down: needle in the groove. */
    advance(dt,on,down,progress){
      const reach=on||down?groove(progress):.8;
      if(still){speed=0;lift=down?0:1;swing=reach;return;}
      speed+=((on?1:0)-speed)*(1-Math.exp(-dt/(on?.34:.62)));
      if(!on&&speed<.004)speed=0;
      angle=(angle+speed*3.4907*dt)%6.2832; // 33 1/3 rpm
      lift+=((down?0:1)-lift)*(1-Math.exp(-dt*(down?7:12)));
      swing+=(reach-swing)*(1-Math.exp(-dt*(lift>.3?6.5:9)));
    }
  };
}

const icon=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS={prev:icon('M18 6v12l-9-6zM6.5 6v12'),next:icon('M6 6v12l9-6zM17.5 6v12'),list:icon('M4 7h16M4 12h16M4 17h10'),close:icon('m6 6 12 12M6 18 18 6'),
  on:icon('M4 10h3l4-3.5v11L7 14H4zM15 9q2.6 3 0 6m2.6-8.6q5 5.600 0 11.200'),off:icon('M4 10h3l4-3.5v11L7 14H4zM15.500 9.500l5 5m0-5-5 5'),remove:icon('M7 12h10')};

export function mountMusic({sound,mode}){
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root=document.createElement('section');
  root.id='iw-music';root.setAttribute('aria-label','Music player');root.hidden=true;
  root.innerHTML=`<div class="mu-embed" hidden></div>
<div class="mu-panel" id="mu-panel" role="dialog" aria-label="Choose a song" hidden>
  <header><strong>Record shelf</strong><button type="button" class="mu-close" aria-label="Close song list">${ICONS.close}</button></header>
  <div class="mu-scroll">
    <h3 id="mu-h3">Provided recordings</h3><ul data-list="provided" aria-labelledby="mu-h3"></ul>
    <h3 id="mu-h0">Original score</h3><ul data-list="score" aria-labelledby="mu-h0"></ul>
    <h3 id="mu-h1">Your songs</h3><ul data-list="own" aria-labelledby="mu-h1"></ul>
    <p class="mu-note">Kept on this device only. Never uploaded.</p>
    <button type="button" class="mu-add">Add your own songs</button><input type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.flac,.wav" multiple hidden>
    <h3 id="mu-h2">On Spotify</h3><ul data-list="spotify" aria-labelledby="mu-h2"></ul>
    <p class="mu-note">Streams from Spotify in its own player once you pick a song. You may hear a preview if you are not signed in there.</p>
  </div>
  <footer><button type="button" class="mu-mute"></button><input type="range" class="mu-volume" min="0" max="100" step="1" aria-label="Music volume"><output></output></footer>
</div>
<div class="mu-deck">
  <button type="button" class="mu-disc"><canvas aria-hidden="true"></canvas></button>
  <div class="mu-read">
    <div class="mu-title"></div><div class="mu-artist"></div>
    <input type="range" class="mu-seek" min="0" max="100" value="0" step="1" aria-label="Position in the song">
    <div class="mu-keys"><button type="button" class="mu-prev" title="Previous song  [" aria-label="Previous song">${ICONS.prev}</button><button type="button" class="mu-next" title="Next song  ]" aria-label="Next song">${ICONS.next}</button><span class="mu-time"></span><button type="button" class="mu-list" aria-expanded="false" aria-controls="mu-panel" aria-label="Song list" title="Song list">${ICONS.list}</button></div>
  </div>
</div><p class="mu-live" aria-live="polite"></p>`;
  document.body.append(root);
  const $=s=>root.querySelector(s);
  const panel=$('.mu-panel'),embedBox=$('.mu-embed'),discButton=$('.mu-disc'),seek=$('.mu-seek'),volume=$('.mu-volume'),file=$('input[type=file]');
  const table=turntable($('canvas'),still);

  let saved={};try{saved=JSON.parse(localStorage.getItem(STORE))||{};}catch{}
  let level=Number.isFinite(saved.volume)?clamp(saved.volume):.6,muted=!!saved.muted,want=saved.on!==false;
  const lists={provided:[],score:[],own:[],spotify:[]};
  let song=null,armed=false,held=false,down=false,running=false,seeking=false,change=0,wake=0;
  let audio,gain,duck,meter,bins,url='',failures=0;
  let frame=null,remote=null,watch=0; // the Spotify iframe and its last reported state
  const save=()=>{try{localStorage.setItem(STORE,JSON.stringify({volume:level,muted,on:want,song:song&&song.kind!=='spotify'?song.id:saved.song}));}catch{}};
  const say=text=>{$('.mu-live').textContent=text;};
  const audible=()=>want&&armed&&!held&&!document.hidden;

  // ------------------------------------------------ local playback
  function graph(){
    const out=sound.output(); // also wakes a context that was created before the first real gesture
    if(!out)return false;
    if(audio)return true;
    const {ctx,bus}=out;
    audio=new Audio();audio.preload='auto';audio.preservesPitch=false;
    gain=ctx.createGain();duck=ctx.createGain();meter=ctx.createAnalyser();
    gain.gain.value=0;meter.fftSize=512;meter.smoothingTimeConstant=.72;bins=new Uint8Array(meter.frequencyBinCount);
    ctx.createMediaElementSource(audio).connect(meter).connect(gain).connect(duck).connect(bus);
    audio.onended=()=>step(1);
    audio.onplaying=()=>{failures=0;};
    audio.onerror=()=>{
      if(!audio.getAttribute('src'))return;
      say(song.title+' cannot be played in this browser');
      $('.mu-artist').textContent='Cannot be played here';
      if(++failures<lists[song.kind].length)step(1);else{want=false;settle();}
    };
    // Headset buttons and the system media keys act on the element directly.
    audio.onpause=()=>{if(running&&!audio.ended&&!audio.error){want=false;settle();}};
    return true;
  }
  const loudness=()=>muted?0:level*level*(mode()==='pause'?.22:mode()==='play'?.8:1);
  function fade(to,tau){if(gain)gain.gain.setTargetAtTime(to,gain.context.currentTime,tau);}
  /** Bring the element in line with what should be heard now. */
  function settle(){if(song){align();label();}}
  function align(){
    if(song.kind==='spotify'){
      if(audio)halt();
      command();
      return;
    }
    if(!audible()){
      if(running){
        running=down=false;
        if(document.hidden||held){fade(0,.004);halt();}
        else{fade(0,.13);const n=++change;setTimeout(()=>{if(n===change&&!running)halt();},480);}
      }
      return;
    }
    if(running||!graph())return;
    running=true;const n=++change;
    // The needle needs a moment to come down before the groove speaks.
    setTimeout(()=>{
      if(n!==change||!running)return;
      if(!url)source();
      down=true;fade(loudness(),.06);
      audio.play().catch(error=>{
        if(n!==change||error.name==='AbortError')return;
        running=down=false;if(error.name==='NotAllowedError')armed=false;label();
      });
    },audio.currentTime>0?120:360);
  }
  function halt(){running=down=false;audio.pause();audio.playbackRate=1;}
  function source(){
    url=song.blob?URL.createObjectURL(song.blob):'./music/'+song.file;
    audio.src=url;audio.playbackRate=1;audio.loop=lists.provided.length+lists.score.length+lists.own.length<2;
  }
  function release(){
    if(!audio)return;
    halt();if(url.startsWith('blob:'))URL.revokeObjectURL(url);
    url='';audio.removeAttribute('src');audio.load();
  }

  // ------------------------------------------------ Spotify's own player
  const post=command=>frame?.contentWindow?.postMessage({command},SPOTIFY);
  function command(){
    if(!frame||!remote?.ready)return;
    const go=audible()&&!sound.muted;
    if(go===remote.asked)return;
    remote.asked=go;post(go?(remote.started?'resume':'play'):'pause');
  }
  function embed(){
    frame=document.createElement('iframe');remote={ready:false,asked:null,started:false,playing:false,at:0,length:0};
    frame.title='Spotify player: '+song.title+' by '+song.artist;
    frame.allow='autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
    frame.width='100%';frame.height='80';
    frame.src=SPOTIFY+'/embed/track/'+song.id+'?utm_source=iframe-api';
    embedBox.replaceChildren(frame);embedBox.hidden=false;
    watch=setInterval(()=>{if(lastMuted!==sound.muted)run();},400); // the mute key has to reach a player we cannot turn down
  }
  function eject(){clearInterval(watch);frame?.remove();frame=remote=null;embedBox.hidden=true;}
  addEventListener('message',e=>{
    if(!frame||e.origin!==SPOTIFY||e.source!==frame.contentWindow)return;
    const {type,payload}=e.data||{};
    if(type==='ready'){post('load_complete_ack');remote.ready=true;command();}
    else if(type==='playback_started')remote.started=true;
    else if(type==='playback_update'&&payload){
      const playing=!payload.isPaused&&!payload.isBuffering;
      if(playing!==remote.playing){
        remote.playing=playing;if(playing)remote.started=true;
        // Its own play button counts too, except when the game itself asked for the pause.
        if(playing&&!want){want=remote.asked=true;save();}
        else if(!playing&&payload.isPaused&&remote.asked&&audible()){want=remote.asked=false;save();}
      }
      remote.at=payload.position/1000||0;remote.length=payload.duration/1000||0;label();
    }
  });

  // ------------------------------------------------ choosing
  async function choose(next,start=true){
    if(!next)return;
    if(start)want=true;
    if(next===song){settle();save();return;}
    const first=!song;
    song=next;change++;second=-1;eject();
    if(running&&!first){
      running=down=false;fade(0,.05);
      const n=change;await new Promise(r=>setTimeout(r,170));
      if(n!==change)return;
    }
    release();
    let art=null;if(song.cover)try{art=await createImageBitmap(song.cover);}catch{}
    if(song!==next)return;
    table.load(song,art);table.draw();
    if(song.kind==='spotify')embed();
    else if('mediaSession' in navigator&&window.MediaMetadata)navigator.mediaSession.metadata=new MediaMetadata({title:song.title,artist:song.artist,album:'Iron Warrior'});
    if(!first){say(song.title+' by '+song.artist);wake=performance.now()+4200;}
    settle();rows();save();run();
  }
  const shelfOf=()=>song.kind==='spotify'?lists.spotify:[...lists.provided,...lists.score,...lists.own];
  function step(by){if(!song)return;const all=shelfOf();choose(all[(all.indexOf(song)+by+all.length)%all.length]);if(all.length===1&&audio){audio.currentTime=0;running=false;settle();}}
  function toggle(){
    if(!song)return;
    armed=true;wake=performance.now()+4200;
    if(song.kind==='spotify'&&remote){want=!remote.playing;remote.asked=null;}else want=!running;
    if(want)say('Playing '+song.title);else say('Music paused');
    settle();save();run();
  }

  // ------------------------------------------------ view
  function rows(){
    for(const kind in lists){
      const list=$(`[data-list=${kind}]`);
      list.replaceChildren(...lists[kind].map((item,i)=>{
        const li=document.createElement('li'),b=document.createElement('button');
        b.type='button';if(item===song)b.setAttribute('aria-current','true');
        for(const [name,text] of [['i',String(i+1).padStart(2,'0')],['b',item.title],['small',item.artist+(item.explicit?' · Explicit':'')],['time',item.seconds?clock(item.seconds):'']]){
          const el=document.createElement(name);el.textContent=text;b.append(el);
        }
        b.onclick=()=>{armed=true;choose(item);};
        li.append(b);
        if(kind==='own'){
          const x=document.createElement('button');x.type='button';x.className='mu-remove';x.innerHTML=ICONS.remove;
          x.setAttribute('aria-label','Remove '+item.title);x.title='Remove from this device';x.onclick=()=>discard(item);li.append(x);
        }
        return li;
      }));
    }
  }
  let shown='';
  function label(){
    if(!song)return;
    const spotify=song.kind==='spotify',playing=spotify?!!remote?.playing:running;
    const key=[song.id,playing,spotify,muted,level,sound.muted].join();
    if(key===shown)return;shown=key;
    $('.mu-title').textContent=$('.mu-title').title=song.title;$('.mu-artist').textContent=song.artist+(sound.muted?' · Sound off':'');
    discButton.setAttribute('aria-label',(playing?'Pause ':'Play ')+song.title);discButton.title=(playing?'Pause':'Play')+'  \\';
    root.classList.toggle('playing',playing);root.classList.toggle('spotify',spotify);
    seek.disabled=volume.disabled=spotify;
    volume.value=Math.round(level*100);volume.style.setProperty('--at',level*100+'%');$('output').textContent=spotify?'In Spotify':muted?'Off':Math.round(level*100)+'%';
    const m=$('.mu-mute');m.innerHTML=muted?ICONS.off:ICONS.on;m.setAttribute('aria-label',muted?'Unmute music':'Mute music');m.disabled=spotify;
  }
  let second=-1,span=0;
  function position(){
    const at=remote?remote.at:audio?.currentTime||0,length=remote?remote.length:(url&&Number.isFinite(audio?.duration)?audio.duration:song?.seconds)||0;
    if(Math.floor(at)!==second||length!==span){
      second=Math.floor(at);span=length;
      const text=clock(at)+' / '+(length?clock(length):'–:––');$('.mu-time').textContent=text;
      if(!seeking){seek.max=Math.max(1,Math.floor(length));seek.value=second;seek.setAttribute('aria-valuetext',text.replace('/','of'));}
    }
    if(!seeking)seek.style.setProperty('--at',(length?clamp(at/length)*100:0).toFixed(2)+'%');
    return length?at/length:0;
  }
  function open(show){
    if(panel.hidden!==show)return;
    panel.hidden=!show;root.classList.toggle('open',show);$('.mu-list').setAttribute('aria-expanded',String(show));
    if(show){rows();(panel.querySelector('[aria-current]')||$('.mu-close')).focus({preventScroll:true});panel.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});}
    else if(panel.contains(document.activeElement))$('.mu-list').focus({preventScroll:true});
  }

  // ------------------------------------------------ the loop: inertia, levels, ducking
  let live=0,prev=0,pressed=0,lastMuted=false;
  function tick(now){
    const flight=mode()==='play';
    live=0;
    const dt=Math.min(.1,(now-prev)/1000);
    if(flight&&dt<.03&&!still){live=requestAnimationFrame(tick);return;} // half rate while the city is on screen
    prev=now;
    if(!song||document.hidden)return;
    if(lastMuted!==sound.muted){lastMuted=sound.muted;if(song.kind==='spotify')command();label();}
    const spinning=remote?remote.playing:running;
    table.advance(dt,spinning,remote?remote.playing:down,position());
    if(audio&&!remote){
      const rate=down||!url||still?1:running?1:Math.max(.25,table.speed);
      if(!running&&!audio.paused&&audio.playbackRate!==rate)audio.playbackRate=rate; // the platter drags the pitch down
      const push=flight?sound.pressure():0;
      if(push!==pressed){pressed=push;duck.gain.setTargetAtTime(1-.42*push,duck.context.currentTime,push?.03:.35);}
    }
    if(spinning&&!remote&&!still){
      meter.getByteFrequencyData(bins);
      for(let i=0;i<table.levels.length;i++){
        const from=Math.floor(1.6*1.115**i),to=Math.max(from+1,Math.floor(1.6*1.115**(i+1)));
        let v=0;for(let k=from;k<to&&k<bins.length;k++)v=Math.max(v,bins[k]);
        v=clamp((v/255-.42)*1.75);table.levels[i]+=(v-table.levels[i])*(v>table.levels[i]?.6:.22);
      }
    }else for(let i=0;i<table.levels.length;i++)table.levels[i]*=.8;
    table.draw();
    root.classList.toggle('awake',now<wake);
    if(spinning||!table.settled||now<wake||!panel.hidden)run();
  }
  function run(){if(!live&&song){if(still)live=setTimeout(()=>tick(performance.now()),250);else{prev=prev&&performance.now()-prev<200?prev:performance.now();live=requestAnimationFrame(tick);}}}

  // ------------------------------------------------ the player's own files
  async function addFiles(files){
    let added=null,failed='';
    for(const f of files){
      if(!/^audio\//.test(f.type)&&!/\.(mp3|m4a|aac|ogg|opus|flac|wav)$/i.test(f.name)){failed=f.name+' is not an audio file';continue;}
      try{
        const head=await f.slice(0,10).arrayBuffer(),h=new Uint8Array(head);
        const size=h[0]===73&&h[1]===68&&h[2]===51?Math.min(f.size,4e6,10+(h[6]<<21|h[7]<<14|h[8]<<7|h[9])):0;
        const tags=readTags(size?await f.slice(0,size).arrayBuffer():head,f.name);
        const item={id:'own-'+crypto.randomUUID(),title:tags.title,artist:tags.artist||'Your song',cover:tags.cover,blob:f,added:Date.now()};
        await shelf.put(item);
        lists.own.push({...item,kind:'own'});added||=lists.own.at(-1);
      }catch(error){failed=error?.name==='QuotaExceededError'?'No room left on this device for '+f.name:'Could not keep '+f.name;}
    }
    rows();$('.mu-add').textContent=failed||'Add your own songs';
    say(failed||'Songs added');
    if(added){armed=true;choose(added);}
  }
  async function discard(item){
    if(item===song)choose(lists.score[0]||lists.own.find(s=>s!==item),want);
    lists.own=lists.own.filter(s=>s!==item);rows();say(item.title+' removed');$('.mu-add').focus();
    try{await shelf.remove(item.id);}catch{}
  }

  // ------------------------------------------------ wiring
  discButton.onclick=toggle;
  $('.mu-prev').onclick=()=>{armed=true;step(-1);};$('.mu-next').onclick=()=>{armed=true;step(1);};
  $('.mu-list').onclick=()=>open(panel.hidden);$('.mu-close').onclick=()=>open(false);
  $('.mu-add').onclick=()=>file.click();
  file.onchange=()=>{const files=[...file.files];file.value='';addFiles(files);};
  seek.oninput=()=>{seeking=true;seek.style.setProperty('--at',seek.value/seek.max*100+'%');seek.setAttribute('aria-valuetext',clock(+seek.value)+' of '+clock(+seek.max));};
  seek.onchange=()=>{seeking=false;second=-1;if(audio&&url)audio.currentTime=+seek.value;run();};
  volume.oninput=()=>{level=volume.value/100;muted=false;if(running)fade(loudness(),.03);label();save();};
  $('.mu-mute').onclick=()=>{muted=!muted;if(running)fade(loudness(),.03);label();save();};
  root.addEventListener('click',()=>{if(mode()==='play')document.activeElement?.blur?.();});
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!panel.hidden){e.stopPropagation();open(false);}
    else if(e.target.matches('input')||panel.contains(e.target))e.stopPropagation();
  });
  document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!root.contains(e.target))open(false);},true);
  addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||root.hidden||!song)return;
    if(e.code==='Backslash')toggle();
    else if(e.code==='BracketLeft'||e.code==='BracketRight'){armed=true;step(e.code==='BracketLeft'?-1:1);}
    else return;
    e.preventDefault();
  },true);
  // Browsers only allow sound after a gesture, so the first one anywhere in the game starts the record.
  const gesture=()=>{if(armed)return;armed=true;settle();run();};
  for(const name of ['pointerup','keydown'])addEventListener(name,e=>{if(e.target===window||!root.contains(e.target))gesture();},true);
  document.addEventListener('visibilitychange',()=>{settle();run();});
  addEventListener('message',e=>{
    if(e.source!==parent||e.origin!==location.origin)return;
    if(e.data?.type==='iron-warrior:pause')held=true;else if(e.data?.type==='iron-warrior:resume')held=false;else return;
    settle();run();
  });
  if('mediaSession' in navigator)for(const [name,act] of [['play',()=>{if(!want)toggle();}],['pause',()=>{if(want)toggle();}],['nexttrack',()=>step(1)],['previoustrack',()=>step(-1)]])try{navigator.mediaSession.setActionHandler(name,act);}catch{}
  new ResizeObserver(()=>table.size()).observe(discButton);
  function screen(){
    const m=mode();
    if(root.dataset.mode===m)return;
    root.dataset.mode=m;root.hidden=!song||m==='boot'||m==='error';
    if(m==='play')open(false);
    if(running)fade(loudness(),m==='pause'?.28:.18);
    wake=performance.now()+3200;run();
  }
  new MutationObserver(screen).observe(document.body,{attributes:true,attributeFilter:['data-mode']});

  (async()=>{
    const catalog=await fetch('./music/tracks.json').then(r=>{if(!r.ok)throw Error('Track list unavailable');return r.json();}).catch(()=>({}));
    lists.score=(catalog.tracks||[]).map(t=>({...t,kind:'score'}));
    lists.provided=(catalog.provided||[]).map(t=>({...t,kind:'provided'}));
    lists.spotify=(catalog.spotify||[]).filter(t=>/^[A-Za-z0-9]{22}$/.test(t.id)).map(t=>({...t,kind:'spotify'}));
    try{lists.own=(await shelf.all()).sort((a,b)=>a.added-b.added).map(s=>({...s,kind:'own'}));}catch{}
    const all=[...lists.provided,...lists.score,...lists.own];
    if(!all.length){root.remove();return;}
    await choose(all.find(s=>s.id===saved.song)||all[0],false);
    root.dataset.mode='';screen();table.size();position();
  })();
}
