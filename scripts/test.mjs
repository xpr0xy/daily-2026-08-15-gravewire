import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {DEFAULT_STATE, PRESETS, renderPattern, encodeWav} from '../src/audio.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
const a=encodeWav(renderPattern(DEFAULT_STATE,1));
const b=encodeWav(renderPattern(DEFAULT_STATE,1));
if(hash(a)!==hash(b)) throw new Error('same state is not deterministic');
const changed={...DEFAULT_STATE,body:DEFAULT_STATE.body+11};
const c=encodeWav(renderPattern(changed,1));
if(hash(a)===hash(c)) throw new Error('material control did not alter bytes');
for(const [name,preset] of Object.entries(PRESETS)) {
  const wav=encodeWav(renderPattern({...DEFAULT_STATE,...preset},1));
  if(wav.length<10000) throw new Error(`${name} is empty`);
}
await writeFile('qa/gravewire-test.wav',a);
console.log(`deterministic ${hash(a).slice(0,16)}; changed ${hash(c).slice(0,16)}; 3 job states rendered`);
