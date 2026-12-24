import tracks from '../../../../src/games/iron-warrior/music-catalog.json';

export function mountMusic({clearKeys}){
  const root=document.createElement('section');root.className='iw-music';root.setAttribute('aria-label','Music player');
  root.innerHTML=`<button type="button" class="iw-music-toggle" aria-expanded="false" aria-controls="iw-music-panel">♫ <span>Soundtrack</span><i></i></button>
    <div id="iw-music-panel" hidden><div class="iw-music-heading">FLIGHT SOUNDTRACK <button type="button" id="iw-music-close" aria-label="Close music player">×</button></div>
    <p id="iw-music-title"></p><p class="iw-music-artist">AC/DC</p><div id="iw-music-tracks" role="group" aria-label="Choose a track"></div>
    <div class="iw-music-transport"><button type="button" id="iw-music-prev" aria-label="Previous track">‹</button><button type="button" id="iw-music-play" aria-label="Play music">Play</button><button type="button" id="iw-music-next" aria-label="Next track">›</button></div>
    <label class="iw-music-volume">VOLUME <input id="iw-music-volume" aria-label="Music volume" type="range" min="0" max="100" value="35"></label>
    <p id="iw-music-status" role="status">Choose a track, then press play.</p></div>`;
  document.body.append(root);
  const by=id=>root.querySelector('#'+id),toggle=root.querySelector('.iw-music-toggle'),panel=by('iw-music-panel');
  const audio=document.createElement('audio');audio.preload='none';audio.id='iw-music-audio';root.append(audio);
  let selected=0,wanted=false,externalPaused=false,modePaused=false,pending=false,lastMode=document.body.dataset.mode;
  try{selected=Math.max(0,Math.min(tracks.length-1,Number(localStorage.getItem('iron-warrior:music-track'))||0));const v=Number(localStorage.getItem('iron-warrior:music-volume'));if(localStorage.getItem('iron-warrior:music-volume')!==null&&Number.isFinite(v))by('iw-music-volume').value=String(Math.max(0,Math.min(100,v)));}catch{}
  audio.volume=Number(by('iw-music-volume').value)/100;
  const buttons=tracks.map((track,index)=>{
    const button=document.createElement('button');button.type='button';button.textContent=String(index+1).padStart(2,'0')+'  '+track.title;
    button.onclick=()=>{wanted=true;modePaused=false;select(index);sync();};by('iw-music-tracks').append(button);return button;
  });
  function draw(){
    const playing=!audio.paused;
    toggle.classList.toggle('is-playing',playing);
    by('iw-music-play').textContent=playing?'Pause':'Play';by('iw-music-play').setAttribute('aria-label',playing?'Pause music':'Play music');
    by('iw-music-title').textContent=tracks[selected].title;
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===selected)));
  }
  function select(index){selected=(index+tracks.length)%tracks.length;audio.src='./music/'+tracks[selected].file;try{localStorage.setItem('iron-warrior:music-track',String(selected));}catch{}draw();}
  function sync(){
    audio.muted=document.getElementById('sound')?.getAttribute('aria-pressed')==='false';
    if(!wanted||document.hidden||externalPaused||modePaused){audio.pause();draw();return;}
    if(audio.paused&&!pending){
      pending=true;by('iw-music-status').textContent='Loading track…';
      audio.play().then(()=>{by('iw-music-status').textContent=audio.muted?'Muted with game sound.':'Now playing';}).catch(error=>{if(error.name!=='AbortError'){wanted=false;by('iw-music-status').textContent='Press play to start the track.';}}).finally(()=>{pending=false;draw();if(wanted&&audio.paused&&!document.hidden&&!externalPaused&&!modePaused)sync();});
    }else if(!audio.paused)by('iw-music-status').textContent=audio.muted?'Muted with game sound.':'Now playing';
  }
  function open(on){panel.hidden=!on;toggle.setAttribute('aria-expanded',String(on));if(on)by('iw-music-play').focus();else toggle.focus();}
  toggle.onclick=()=>open(panel.hidden);by('iw-music-close').onclick=()=>open(false);
  by('iw-music-play').onclick=()=>{wanted=audio.paused;modePaused=false;if(!wanted)by('iw-music-status').textContent='Paused';sync();};
  by('iw-music-prev').onclick=()=>{modePaused=false;select(selected-1);sync();};
  by('iw-music-next').onclick=()=>{modePaused=false;select(selected+1);sync();};
  by('iw-music-volume').oninput=event=>{audio.volume=Number(event.target.value)/100;try{localStorage.setItem('iron-warrior:music-volume',event.target.value);}catch{}};
  audio.addEventListener('play',draw);audio.addEventListener('pause',draw);
  audio.addEventListener('ended',()=>{select(selected+1);sync();});
  audio.addEventListener('error',()=>{wanted=false;by('iw-music-status').textContent='Track unavailable. Select it again to retry.';draw();});
  root.addEventListener('pointerdown',event=>{clearKeys();event.stopPropagation();});
  root.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();open(false);}});
  new MutationObserver(()=>{const mode=document.body.dataset.mode;if(mode!==lastMode){modePaused=mode==='pause';lastMode=mode;sync();}}).observe(document.body,{attributes:true,attributeFilter:['data-mode']});
  new MutationObserver(sync).observe(document.getElementById('sound'),{attributes:true,attributeFilter:['aria-pressed']});
  document.addEventListener('visibilitychange',sync);
  addEventListener('message',event=>{if(event.source!==parent||event.origin!==location.origin)return;if(event.data?.type==='iron-warrior:pause'){externalPaused=true;sync();}else if(event.data?.type==='iron-warrior:resume'){externalPaused=false;sync();}});
  addEventListener('pagehide',()=>{wanted=false;audio.pause();audio.removeAttribute('src');audio.load();});
  select(selected);draw();
}
