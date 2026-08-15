import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=process.env.QA_URL || 'http://127.0.0.1:4187';
const browser=await chromium.launch({headless:true});
const errors=[];
const hash=buf=>createHash('sha256').update(buf).digest('hex');
async function open(width,height){const page=await browser.newPage({viewport:{width,height},acceptDownloads:true});page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('pageerror',e=>errors.push(e.message));await page.goto(base,{waitUntil:'networkidle'});if(await page.getAttribute('body','data-product')!=='gravewire')throw new Error('wrong project served');return page}
const page=await open(1600,900);
await page.screenshot({path:'qa/gravewire-desktop.png'});
const baseHash=await page.evaluate(async()=>{const b=window.__gravewire.wav();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).map(x=>x.toString(16).padStart(2,'0')).join('')});
for(const id of ['body','bite','decay','drive','space','feedback']){
  const result=await page.evaluate(id=>{const before=window.__gravewire.wav();const el=document.getElementById(id);el.value=String(Math.min(+el.max,+el.value+9));el.dispatchEvent(new Event('input',{bubbles:true}));const after=window.__gravewire.wav();let diff=0;for(let i=44;i<Math.min(before.length,after.length);i++)if(before[i]!==after[i])diff++;return diff},id);
  if(result<100)throw new Error(`${id} changed only ${result} bytes`);
  await page.evaluate(()=>window.__gravewire.setState(JSON.parse(JSON.stringify({root:5,mode:'minor',octave:1,bpm:138,swing:58,length:16,body:62,bite:48,decay:68,drive:44,space:24,feedback:38,notes:[0,-1,0,2,-1,4,3,-1,0,-1,5,4,-1,2,1,-1],accents:[1,0,0,1,0,1,0,0,1,0,1,0,0,1,0,0],slides:[0,0,1,0,0,1,0,0,0,0,1,0,0,1,0,0]}))));
}
const noteDiff=await page.evaluate(()=>{const a=window.__gravewire.wav();document.querySelector('.pitch[data-step="1"][data-degree="6"]').click();const b=window.__gravewire.wav();let n=0;for(let i=44;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])n++;return n});
if(noteDiff<100)throw new Error('pitch gesture did not alter audio');
for(const name of ['halftime weight','garage skip','dnb teeth']){await page.click(`[data-preset="${name}"]`);const active=await page.locator('.pitch.active').count();if(active<4)throw new Error(`${name} failed`)}
await page.click('[data-preset="garage skip"]');
await page.click('#play');await page.waitForFunction(()=>document.getElementById('status').textContent==='PLAY');await page.waitForTimeout(250);await page.click('#stop');
const dl=page.waitForEvent('download');await page.click('#export');const download=await dl;await download.saveAs('qa/gravewire-export.wav');
const file=await import('node:fs/promises').then(m=>m.readFile('qa/gravewire-export.wav'));if(file.length<10000)throw new Error('empty export');
const repeatHash=await page.evaluate(async()=>{const a=window.__gravewire.wav(),b=window.__gravewire.wav();const h=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',x))).map(v=>v.toString(16).padStart(2,'0')).join('');return [await h(a),await h(b)]});if(repeatHash[0]!==repeatHash[1])throw new Error('browser render nondeterministic');
const mobile=await open(375,812);await mobile.screenshot({path:'qa/gravewire-mobile.png',scale:'css'});const geo=await mobile.evaluate(()=>({innerWidth,scrollWidth:document.documentElement.scrollWidth,material:[...document.querySelectorAll('details summary span')].filter(x=>x.textContent==='material').length,buttons:[...document.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=35)}));if(geo.scrollWidth!==geo.innerWidth)throw new Error(`mobile overflow ${JSON.stringify(geo)}`);if(geo.material!==3)throw new Error('material groups missing on mobile');
await page.close();await mobile.close();await browser.close();if(errors.length)throw new Error(`console errors: ${errors.join(' | ')}`);
console.log(JSON.stringify({desktop:'1600x900',mobile:'375x812',baseHash:baseHash.slice(0,16),noteDiff,exportBytes:file.length,exportHash:hash(file).slice(0,16),consoleErrors:0,geo},null,2));
