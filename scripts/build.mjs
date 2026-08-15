import {cp, mkdir, rm} from 'node:fs/promises';
await rm('docs',{recursive:true,force:true});
await mkdir('docs',{recursive:true});
for (const file of ['index.html','style.css','app.js','audio.js']) await cp(`src/${file}`,`docs/${file}`);
console.log('built docs/');
