export const SAMPLE_RATE = 44100;
export const ROOTS = ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
export const MODES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10]
};

export const DEFAULT_STATE = {
  root: 5, mode: 'minor', octave: 1, bpm: 138, swing: 58, length: 16,
  body: 62, bite: 48, decay: 68, drive: 44, space: 24, feedback: 38,
  notes: [0,-1,0,2,-1,4,3,-1,0,-1,5,4,-1,2,1,-1],
  accents: [1,0,0,1,0,1,0,0,1,0,1,0,0,1,0,0],
  slides: [0,0,1,0,0,1,0,0,0,0,1,0,0,1,0,0]
};

export const PRESETS = {
  'halftime weight': {bpm: 140, swing: 50, mode:'phrygian', body:38, bite:32, decay:82, drive:56, space:18, feedback:35, notes:[0,-1,-1,-1,0,-1,1,-1,3,-1,-1,-1,2,-1,1,-1], accents:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], slides:[0,0,0,1,0,1,0,0,0,0,0,1,0,1,0,0]},
  'garage skip': {bpm: 132, swing: 64, mode:'minor', body:68, bite:54, decay:42, drive:38, space:32, feedback:44, notes:[0,-1,2,0,-1,4,-1,3,0,-1,5,-1,2,3,-1,1], accents:[1,0,1,0,0,1,0,0,1,0,1,0,0,1,0,0], slides:[0,0,0,1,0,0,0,1,0,0,1,0,0,0,1,0]},
  'dnb teeth': {bpm: 174, swing: 54, mode:'dorian', body:86, bite:76, decay:34, drive:72, space:12, feedback:28, notes:[0,0,-1,3,5,-1,4,2,0,-1,6,5,-1,3,2,1], accents:[1,0,0,1,1,0,0,1,1,0,1,0,0,1,0,1], slides:[0,1,0,0,1,0,1,0,0,0,1,0,0,1,1,0]}
};

export function normalizeState(input = {}) {
  const s = {...DEFAULT_STATE, ...input};
  s.notes = Array.from({length:16}, (_,i) => Number.isInteger(s.notes?.[i]) ? Math.max(-1, Math.min(6, s.notes[i])) : -1);
  s.accents = Array.from({length:16}, (_,i) => s.accents?.[i] ? 1 : 0);
  s.slides = Array.from({length:16}, (_,i) => s.slides?.[i] ? 1 : 0);
  s.length = Math.max(4, Math.min(16, Math.round(s.length)));
  return s;
}

function midiToHz(midi) { return 440 * 2 ** ((midi - 69) / 12); }
function softClip(x, drive) { const k = 1 + drive * 8; return Math.tanh(x * k) / Math.tanh(k); }

export function renderPattern(input, loops = 2) {
  const s = normalizeState(input);
  const stepSeconds = 60 / s.bpm / 4;
  const tail = 0.45 + s.decay / 100 * 0.95;
  const frames = Math.ceil((s.length * loops * stepSeconds + tail) * SAMPLE_RATE);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const degreeMap = MODES[s.mode] || MODES.minor;
  const baseMidi = 24 + s.octave * 12 + s.root;
  const cutoff = 70 + (s.bite / 100) ** 2 * 3100;
  const body = s.body / 100;
  const drive = s.drive / 100;
  let lpL = 0, lpR = 0;

  for (let loop = 0; loop < loops; loop++) {
    for (let step = 0; step < s.length; step++) {
      const degree = s.notes[step];
      if (degree < 0) continue;
      const oddShift = step % 2 ? stepSeconds * ((s.swing - 50) / 100) : 0;
      const start = Math.round((loop * s.length * stepSeconds + step * stepSeconds + oddShift) * SAMPLE_RATE);
      const dur = stepSeconds * (0.72 + s.decay / 100 * 1.8);
      const end = Math.min(frames, start + Math.round(dur * SAMPLE_RATE));
      const freq = midiToHz(baseMidi + degreeMap[degree]);
      let nextFreq = freq;
      if (s.slides[step]) {
        for (let seek = 1; seek <= s.length; seek++) {
          const n = s.notes[(step + seek) % s.length];
          if (n >= 0) { nextFreq = midiToHz(baseMidi + degreeMap[n]); break; }
        }
      }
      const accent = s.accents[step] ? 1.28 : 1;
      for (let i = start; i < end; i++) {
        const t = (i - start) / SAMPLE_RATE;
        const p = Math.min(1, t / Math.max(0.001, dur));
        const f = s.slides[step] ? freq * (nextFreq / freq) ** (p ** 2.2) : freq;
        const attack = Math.min(1, t / 0.006);
        const env = attack * Math.exp(-t / (0.08 + s.decay / 100 * 0.54));
        const phase = 2 * Math.PI * f * t;
        const sub = Math.sin(phase * 0.5) * (0.62 - body * 0.22);
        const sine = Math.sin(phase) * (0.44 - body * 0.18);
        const sawL = (2 * ((f * t) % 1) - 1);
        const sawR = (2 * (((f * 1.006) * t + 0.17) % 1) - 1);
        const rawL = (sub + sine + sawL * body * 0.58) * env * accent;
        const rawR = (sub + sine + sawR * body * 0.58) * env * accent;
        const alpha = 1 - Math.exp(-2 * Math.PI * Math.min(cutoff * (1 + env * 1.7), 8500) / SAMPLE_RATE);
        lpL += alpha * (rawL - lpL); lpR += alpha * (rawR - lpR);
        left[i] += softClip(lpL, drive) * 0.72;
        right[i] += softClip(lpR, drive) * 0.72;
      }
    }
  }

  const delayFrames = Math.round(stepSeconds * 3 * SAMPLE_RATE);
  const wet = s.space / 100 * 0.56;
  const fb = s.feedback / 100 * 0.72;
  for (let i = delayFrames; i < frames; i++) {
    left[i] += right[i - delayFrames] * wet;
    right[i] += left[i - delayFrames] * wet;
    left[i] += left[i - delayFrames] * fb * wet;
    right[i] += right[i - delayFrames] * fb * wet;
  }
  let peak = 0;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const gain = peak > 0.97 ? 0.97 / peak : 1;
  if (gain !== 1) for (let i = 0; i < frames; i++) { left[i] *= gain; right[i] *= gain; }
  return {left, right, sampleRate:SAMPLE_RATE, state:s};
}

export function encodeWav(rendered) {
  const {left,right,sampleRate} = rendered;
  const buffer = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(buffer);
  const text = (offset, value) => [...value].forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
  text(0,'RIFF'); view.setUint32(4,36 + left.length * 4,true); text(8,'WAVE'); text(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,2,true);
  view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*4,true); view.setUint16(32,4,true); view.setUint16(34,16,true);
  text(36,'data'); view.setUint32(40,left.length*4,true);
  let o=44;
  for(let i=0;i<left.length;i++) for(const v of [left[i],right[i]]) { view.setInt16(o, Math.round(Math.max(-1,Math.min(1,v))*32767), true); o+=2; }
  return new Uint8Array(buffer);
}

export function stateKey(input) {
  const s=normalizeState(input);
  return JSON.stringify({root:s.root,mode:s.mode,octave:s.octave,bpm:s.bpm,swing:s.swing,length:s.length,body:s.body,bite:s.bite,decay:s.decay,drive:s.drive,space:s.space,feedback:s.feedback,notes:s.notes,accents:s.accents,slides:s.slides});
}
