import {DEFAULT_STATE, PRESETS, ROOTS, normalizeState, renderPattern, encodeWav, stateKey} from './audio.js';

let state = normalizeState(DEFAULT_STATE);
let rendered;
let audioContext;
let voice;
let pendingVoice;
let playTimer;
let renderTimer;
let pendingTimer;
let playbackToken = 0;
let isPlaying = false;
let transport = {anchor: 0, bpm: state.bpm, length: state.length};

const $ = id => document.getElementById(id);
const matrix = $('matrix');
const tools = $('step-tools');
const scope = $('scope');
const ctx = scope.getContext('2d');
const material = ['body', 'bite', 'decay', 'drive', 'space', 'feedback'];

ROOTS.forEach((name, i) => $('root').add(new Option(name, i)));

function createSequence() {
  matrix.replaceChildren();
  for (let row = 6; row >= 0; row--) {
    for (let step = 0; step < 16; step++) {
      const button = document.createElement('button');
      button.className = 'pitch';
      button.dataset.step = step;
      button.dataset.degree = row;
      button.setAttribute('role', 'gridcell');
      button.setAttribute('aria-label', `step ${step + 1}, degree ${row + 1}`);
      button.addEventListener('click', () => {
        state.notes[step] = state.notes[step] === row ? -1 : row;
        changed('structural');
      });
      matrix.append(button);
    }
  }

  tools.replaceChildren();
  for (let step = 0; step < 16; step++) {
    const cell = document.createElement('div');
    cell.className = 'step-cell';
    for (const [key, label] of [['accents', 'A'], ['slides', 'S']]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.setAttribute('aria-label', `${key === 'accents' ? 'accent' : 'slide'} step ${step + 1}`);
      button.addEventListener('click', () => {
        state[key][step] = state[key][step] ? 0 : 1;
        changed('structural');
      });
      cell.append(button);
    }
    const number = document.createElement('b');
    number.textContent = String(step + 1).padStart(2, '0');
    cell.append(number);
    tools.append(cell);
  }
}

function sync() {
  for (const id of ['root', 'mode', 'octave', 'bpm', 'swing', 'length']) $(id).value = state[id];
  material.forEach(id => {
    $(id).value = state[id];
    $(`${id}-out`).value = state[id];
    $(id).style.setProperty('--fill', `${state[id]}%`);
  });
  [...matrix.children].forEach(button => {
    const step = +button.dataset.step;
    button.classList.toggle('active', state.notes[step] === +button.dataset.degree);
    button.classList.toggle('outside', step >= state.length);
  });
  [...tools.children].forEach((cell, i) => {
    cell.children[0].classList.toggle('on', !!state.accents[i]);
    cell.children[1].classList.toggle('on', !!state.slides[i]);
    cell.style.opacity = i < state.length ? '1' : '.16';
  });
  $('root-readout').textContent = `${ROOTS[state.root]} ${state.mode}`.toUpperCase();
  $('tempo-readout').textContent = `${state.bpm} BPM · ${state.swing}% SWING`;
}

function playbackStatus() {
  return pendingVoice ? 'QUEUE' : isPlaying ? 'PLAY' : 'READY';
}

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    rendered = renderPattern(state, 2);
    drawScope();
    $('status').textContent = playbackStatus();
  }, 30);
}

function changed(kind = 'immediate') {
  document.querySelectorAll('[data-preset]').forEach(button => button.classList.remove('selected'));
  sync();
  scheduleRender();
  if (!isPlaying) {
    $('status').textContent = 'RENDER';
    return;
  }
  if (kind === 'structural' || pendingVoice) queueStructuralRefresh();
  else refreshPlaybackInPhase();
}

function drawScope() {
  const width = scope.width;
  const height = scope.height;
  ctx.fillStyle = '#d9d3c5';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#b4aea1';
  ctx.lineWidth = 1;
  for (let x = 0; x < width; x += 75) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  ctx.strokeStyle = '#0b0b0a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const stride = Math.max(1, Math.floor(rendered.left.length / width));
  for (let x = 0; x < width; x++) {
    let peak = 0;
    for (let i = x * stride; i < Math.min(rendered.left.length, (x + 1) * stride); i++) peak = Math.max(peak, Math.abs(rendered.left[i]));
    const y = height / 2 - peak * height * .43;
    x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  for (let x = width - 1; x >= 0; x--) {
    let peak = 0;
    for (let i = x * stride; i < Math.min(rendered.right.length, (x + 1) * stride); i++) peak = Math.max(peak, Math.abs(rendered.right[i]));
    ctx.lineTo(x, height / 2 + peak * height * .43);
  }
  ctx.closePath();
  ctx.fillStyle = '#ff4d19';
  ctx.fill();
  ctx.stroke();
}

function durationFor(input = state) {
  return input.length * 60 / input.bpm / 4;
}

function phaseAt(time = audioContext?.currentTime || 0) {
  const duration = transport.length * 60 / transport.bpm / 4;
  if (!duration) return 0;
  const elapsed = time - transport.anchor;
  return ((elapsed % duration) + duration) % duration / duration;
}

function createVoice(input, gainValue = 1) {
  const snapshot = normalizeState(structuredClone(input));
  const audio = renderPattern(snapshot, 4);
  const buffer = audioContext.createBuffer(2, audio.left.length, audio.sampleRate);
  buffer.copyToChannel(audio.left, 0);
  buffer.copyToChannel(audio.right, 1);
  const source = audioContext.createBufferSource();
  const gain = audioContext.createGain();
  const duration = durationFor(snapshot);
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = duration;
  source.loopEnd = duration * 2;
  gain.gain.value = gainValue;
  source.connect(gain).connect(audioContext.destination);
  return {source, gain, duration, state: snapshot};
}

function cancelPendingVoice() {
  clearTimeout(pendingTimer);
  if (pendingVoice) {
    try { pendingVoice.source.stop(); } catch {}
    pendingVoice = undefined;
  }
}

function beginPlayhead() {
  clearInterval(playTimer);
  playTimer = setInterval(() => {
    const step = Math.floor(phaseAt() * transport.length) % transport.length;
    document.querySelectorAll('.pitch.playing').forEach(node => node.classList.remove('playing'));
    document.querySelectorAll(`.pitch[data-step="${step}"]`).forEach(node => node.classList.add('playing'));
  }, 25);
}

async function play() {
  if (isPlaying) return;
  audioContext ||= new AudioContext();
  await audioContext.resume();
  const now = audioContext.currentTime;
  voice = createVoice(state);
  transport = {anchor: now, bpm: state.bpm, length: state.length};
  voice.source.start(now, voice.duration);
  isPlaying = true;
  playbackToken++;
  $('play').setAttribute('aria-pressed', 'true');
  $('status').textContent = 'PLAY';
  beginPlayhead();
}

function refreshPlaybackInPhase() {
  if (!isPlaying || !audioContext || !voice) return;
  const now = audioContext.currentTime;
  const phase = phaseAt(now);
  const next = createVoice(state, 0);
  next.source.start(now, next.duration + phase * next.duration);
  next.gain.gain.setValueAtTime(0, now);
  next.gain.gain.linearRampToValueAtTime(1, now + .025);
  voice.gain.gain.cancelScheduledValues(now);
  voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
  voice.gain.gain.linearRampToValueAtTime(0, now + .025);
  try { voice.source.stop(now + .03); } catch {}
  voice = next;
  transport = {anchor: now - phase * next.duration, bpm: state.bpm, length: state.length};
  playbackToken++;
  $('status').textContent = 'PLAY';
}

function queueStructuralRefresh() {
  if (!isPlaying || !audioContext || !voice) return;
  cancelPendingVoice();
  const now = audioContext.currentTime;
  const currentDuration = transport.length * 60 / transport.bpm / 4;
  const phase = phaseAt(now);
  let remaining = (1 - phase) * currentDuration;
  if (remaining < .04) remaining += currentDuration;
  const boundary = now + remaining;
  const next = createVoice(state, 0);
  next.source.start(boundary, next.duration);
  next.gain.gain.setValueAtTime(0, boundary);
  next.gain.gain.linearRampToValueAtTime(1, boundary + .02);
  pendingVoice = next;
  $('status').textContent = 'QUEUE';
  const queuedToken = ++playbackToken;
  pendingTimer = setTimeout(() => {
    if (!pendingVoice || queuedToken !== playbackToken) return;
    const old = voice;
    const current = audioContext.currentTime;
    old.gain.gain.cancelScheduledValues(current);
    old.gain.gain.setValueAtTime(old.gain.gain.value, current);
    old.gain.gain.linearRampToValueAtTime(0, current + .02);
    try { old.source.stop(current + .03); } catch {}
    voice = pendingVoice;
    pendingVoice = undefined;
    transport = {anchor: boundary, bpm: voice.state.bpm, length: voice.state.length};
    $('status').textContent = 'PLAY';
  }, Math.max(0, remaining * 1000));
}

function stop() {
  isPlaying = false;
  playbackToken++;
  cancelPendingVoice();
  if (voice) {
    try { voice.source.stop(); } catch {}
    voice = undefined;
  }
  clearInterval(playTimer);
  document.querySelectorAll('.pitch.playing').forEach(node => node.classList.remove('playing'));
  $('play').setAttribute('aria-pressed', 'false');
  $('status').textContent = 'READY';
}

function download(bytes, name, type) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([bytes], {type}));
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

$('play').addEventListener('click', play);
$('stop').addEventListener('click', stop);
for (const id of material) $(id).addEventListener('input', event => {
  state[id] = +event.target.value;
  changed('immediate');
});
for (const id of ['root', 'octave', 'bpm', 'swing', 'length']) $(id).addEventListener('change', event => {
  const incoming = Number(event.target.value);
  if (id === 'bpm') state.bpm = Number.isFinite(incoming) && incoming ? Math.max(70, Math.min(190, Math.round(incoming))) : state.bpm;
  else if (id === 'swing') state.swing = Number.isFinite(incoming) && incoming ? Math.max(50, Math.min(75, Math.round(incoming))) : state.swing;
  else state[id] = incoming;
  changed('structural');
});
$('mode').addEventListener('change', event => {
  state.mode = event.target.value;
  changed('structural');
});
document.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => {
  const bpm = state.bpm;
  state = normalizeState({...state, ...PRESETS[button.dataset.preset], bpm});
  sync();
  scheduleRender();
  if (isPlaying) queueStructuralRefresh();
  document.querySelectorAll('[data-preset]').forEach(node => node.classList.toggle('selected', node === button));
  $('export-status').textContent = `LOADED: ${button.dataset.preset.toUpperCase()} · ${bpm} BPM HELD`;
}));
$('export').addEventListener('click', () => {
  const bytes = encodeWav(renderPattern(state, 2));
  download(bytes, `gravewire-${ROOTS[state.root].replace('♯', 's')}-${state.bpm}.wav`, 'audio/wav');
  $('export-status').textContent = `WAV CUT · ${(bytes.length / 1048576).toFixed(2)} MB`;
});
$('recipe').addEventListener('click', () => {
  download(new TextEncoder().encode(stateKey(state)), 'gravewire-recipe.json', 'application/json');
  $('export-status').textContent = 'RECIPE SAVED';
});

createSequence();
sync();
rendered = renderPattern(state, 2);
drawScope();

window.__gravewire = {
  getState: () => structuredClone(state),
  setState: input => { state = normalizeState(input); changed('structural'); },
  render: () => renderPattern(state, 1),
  wav: () => encodeWav(renderPattern(state, 1)),
  stateKey: () => stateKey(state),
  isPlaying: () => isPlaying,
  sourceLoops: () => !!voice?.source.loop,
  playbackToken: () => playbackToken,
  phase: () => phaseAt(),
  pending: () => !!pendingVoice
};
