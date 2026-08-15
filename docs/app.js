import {DEFAULT_STATE, PRESETS, ROOTS, MODES, normalizeState, renderPattern, encodeWav, stateKey} from './audio.js';
let state=normalizeState(DEFAULT_STATE), rendered, audioContext, source, playTimer, renderTimer, playbackRefreshTimer, playbackToken=0, isPlaying=false;
const $=id=>document.getElementById(id);
const matrix=$('matrix'), tools=$('step-tools'), scope=$('scope'), ctx=scope.getContext('2d');
const material=['body','bite','decay','drive','space','feedback'];

ROOTS.forEach((name,i)=>$('root').add(new Option(name,i)));
function createSequence(){
  matrix.replaceChildren();
  for(let row=6;row>=0;row--) for(let step=0;step<16;step++){
    const b=document.createElement('button'); b.className='pitch'; b.dataset.step=step; b.dataset.degree=row;
    b.setAttribute('role','gridcell'); b.setAttribute('aria-label',`step ${step+1}, degree ${row+1}`);
    b.addEventListener('click',()=>{state.notes[step]=state.notes[step]===row?-1:row; changed();}); matrix.append(b);
  }
  tools.replaceChildren();
  for(let step=0;step<16;step++){
    const cell=document.createElement('div'); cell.className='step-cell';
    for(const [key,label] of [['accents','A'],['slides','S']]){const b=document.createElement('button');b.textContent=label;b.setAttribute('aria-label',`${key==='accents'?'accent':'slide'} step ${step+1}`);b.addEventListener('click',()=>{state[key][step]=state[key][step]?0:1;changed();});cell.append(b)}
    const n=document.createElement('b');n.textContent=String(step+1).padStart(2,'0');cell.append(n);tools.append(cell);
  }
}
function sync(){
  for(const id of ['root','mode','octave','bpm','swing','length']) $(id).value=state[id];
  material.forEach(id=>{$(id).value=state[id];$(`${id}-out`).value=state[id];$(id).style.setProperty('--fill',`${state[id]}%`)});
  [...matrix.children].forEach(b=>{const step=+b.dataset.step;b.classList.toggle('active',state.notes[step]===+b.dataset.degree);b.classList.toggle('outside',step>=state.length)});
  [...tools.children].forEach((cell,i)=>{cell.children[0].classList.toggle('on',!!state.accents[i]);cell.children[1].classList.toggle('on',!!state.slides[i]);cell.style.opacity=i<state.length?'1':'.16'});
  $('root-readout').textContent=`${ROOTS[state.root]} ${state.mode}`.toUpperCase(); $('tempo-readout').textContent=`${state.bpm} BPM · ${state.swing}% SWING`;
}
function scheduleRender(){clearTimeout(renderTimer);renderTimer=setTimeout(()=>{rendered=renderPattern(state,2);drawScope();$('status').textContent=isPlaying?'PLAY':'READY'},30)}
function changed(){document.querySelectorAll('[data-preset]').forEach(b=>b.classList.remove('selected'));sync();$('status').textContent=isPlaying?'PLAY':'RENDER';scheduleRender();if(isPlaying)schedulePlaybackRefresh()}
function drawScope(){
  const w=scope.width,h=scope.height;ctx.fillStyle='#d9d3c5';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#b4aea1';ctx.lineWidth=1;
  for(let x=0;x<w;x+=75){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}
  ctx.strokeStyle='#0b0b0a';ctx.lineWidth=2;ctx.beginPath();const stride=Math.max(1,Math.floor(rendered.left.length/w));
  for(let x=0;x<w;x++){let peak=0;for(let i=x*stride;i<Math.min(rendered.left.length,(x+1)*stride);i++)peak=Math.max(peak,Math.abs(rendered.left[i]));const y=h/2-peak*h*.43;x?ctx.lineTo(x,y):ctx.moveTo(x,y)}
  for(let x=w-1;x>=0;x--){let peak=0;for(let i=x*stride;i<Math.min(rendered.right.length,(x+1)*stride);i++)peak=Math.max(peak,Math.abs(rendered.right[i]));ctx.lineTo(x,h/2+peak*h*.43)}ctx.closePath();ctx.fillStyle='#ff4d19';ctx.fill();ctx.stroke();
}
async function startPlayback(){
  const token=++playbackToken;audioContext ||= new AudioContext();await audioContext.resume();if(token!==playbackToken)return;
  if(source){try{source.stop()}catch{}source=null}clearInterval(playTimer);
  rendered=renderPattern(state,4);const buffer=audioContext.createBuffer(2,rendered.left.length,rendered.sampleRate);buffer.copyToChannel(rendered.left,0);buffer.copyToChannel(rendered.right,1);
  const patternSeconds=state.length*60/state.bpm/4;source=audioContext.createBufferSource();source.buffer=buffer;source.loop=true;source.loopStart=patternSeconds;source.loopEnd=patternSeconds*3;source.connect(audioContext.destination);source.start(0,patternSeconds);
  isPlaying=true;$('play').setAttribute('aria-pressed','true');$('status').textContent='PLAY';const start=performance.now(),stepMs=60000/state.bpm/4;
  playTimer=setInterval(()=>{const step=Math.floor((performance.now()-start)/stepMs)%state.length;document.querySelectorAll('.pitch.playing').forEach(x=>x.classList.remove('playing'));document.querySelectorAll(`.pitch[data-step="${step}"]`).forEach(x=>x.classList.add('playing'))},25);
}
function schedulePlaybackRefresh(){clearTimeout(playbackRefreshTimer);playbackRefreshTimer=setTimeout(()=>{if(isPlaying)startPlayback()},55)}
async function play(){if(isPlaying)return;await startPlayback()}
function stop(){isPlaying=false;playbackToken++;clearTimeout(playbackRefreshTimer);if(source){try{source.stop()}catch{}source=null}clearInterval(playTimer);document.querySelectorAll('.pitch.playing').forEach(x=>x.classList.remove('playing'));$('play').setAttribute('aria-pressed','false');$('status').textContent='READY'}
function download(bytes,name,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
$('play').addEventListener('click',play);$('stop').addEventListener('click',stop);
for(const id of material){$(id).addEventListener('input',e=>{state[id]=+e.target.value;changed()})}
for(const id of ['root','octave','bpm','swing','length']) $(id).addEventListener('change',e=>{state[id]=+e.target.value;changed()});
$('mode').addEventListener('change',e=>{state.mode=e.target.value;changed()});
document.querySelectorAll('[data-preset]').forEach(b=>b.addEventListener('click',()=>{state=normalizeState({...state,...PRESETS[b.dataset.preset]});sync();scheduleRender();if(isPlaying)schedulePlaybackRefresh();document.querySelectorAll('[data-preset]').forEach(x=>x.classList.toggle('selected',x===b));$('export-status').textContent=`LOADED: ${b.dataset.preset.toUpperCase()}`}));
$('export').addEventListener('click',()=>{const bytes=encodeWav(renderPattern(state,2));download(bytes,`gravewire-${ROOTS[state.root].replace('♯','s')}-${state.bpm}.wav`,'audio/wav');$('export-status').textContent=`WAV CUT · ${(bytes.length/1048576).toFixed(2)} MB`});
$('recipe').addEventListener('click',()=>{download(new TextEncoder().encode(stateKey(state)),'gravewire-recipe.json','application/json');$('export-status').textContent='RECIPE SAVED'});
createSequence();sync();rendered=renderPattern(state,2);drawScope();
window.__gravewire={getState:()=>structuredClone(state),setState:s=>{state=normalizeState(s);changed()},render:()=>renderPattern(state,1),wav:()=>encodeWav(renderPattern(state,1)),stateKey:()=>stateKey(state),isPlaying:()=>isPlaying,sourceLoops:()=>!!source?.loop,playbackToken:()=>playbackToken};
