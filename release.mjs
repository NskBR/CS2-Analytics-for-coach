import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {copyFile,cp,mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.dirname(fileURLToPath(import.meta.url));
const resolve=(...parts)=>path.join(root,...parts);
const version=JSON.parse(await readFile(resolve('tauri.conf.json'),'utf8')).version;
const history=JSON.parse(await readFile(resolve('ui/settings/release-history.json'),'utf8'));
const name='Tactix-Windows-x64-setup.exe';
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Use o Node.js x64 no Windows para gerar este instalador.');
if(!/^\d+\.\d+\.\d+$/.test(version)||history[0]?.version!==version)throw Error('Atualize a versão e a primeira entrada do histórico antes do build.');
const cargoVersion=(await readFile(resolve('Cargo.toml'),'utf8')).match(/^version = "([^"]+)"/m)?.[1];
if(cargoVersion!==version)throw Error('A versão do Cargo precisa coincidir com tauri.conf.json.');

const runtime=resolve('.release-runtime');
await mkdir(path.join(runtime,'node_modules','@laihoe'),{recursive:true});
for(const file of ['dev-server.ts','demo-worker.mjs','demo-replay.mjs']){
 await copyFile(resolve(file),path.join(runtime,file));
}
await copyFile(resolve('node_modules','@oven','bun-windows-x64','bin','bun.exe'),path.join(runtime,'bun.exe'));
for(const pkg of ['demoparser2','demoparser2-win32-x64-msvc']){
 await cp(resolve('node_modules','@laihoe',pkg),path.join(runtime,'node_modules','@laihoe',pkg),{recursive:true});
}
const bunFiles=await readdir(resolve('node_modules','@oven','bun-windows-x64'));
for(const license of bunFiles.filter(file=>/^licen[cs]e/i.test(file))){
 await copyFile(resolve('node_modules','@oven','bun-windows-x64',license),path.join(runtime,'BUN-'+license));
}

const cli=resolve('node_modules','@tauri-apps','cli','tauri.js');
const run=spawnSync(process.execPath,[cli,'build','--config','tauri.release.conf.json','--bundles','nsis'],{cwd:root,stdio:'inherit'});
if(run.error)throw run.error;
if(run.status!==0)process.exit(run.status||1);

const nsis=resolve('target','release','bundle','nsis');
const installers=(await readdir(nsis)).filter(file=>file.startsWith('Tactix_'+version+'_')&&file.endsWith('-setup.exe'));
if(installers.length!==1)throw Error('O build não gerou exatamente um instalador NSIS correspondente à versão.');
const output=resolve('release',version);
await mkdir(output,{recursive:true});
const installer=path.join(output,name);
await copyFile(path.join(nsis,installers[0]),installer);
const hash=createHash('sha256');
for await(const chunk of createReadStream(installer))hash.update(chunk);
const manifest={schema:1,version,file:name,size:(await stat(installer)).size,sha256:hash.digest('hex'),history};
await writeFile(path.join(output,'latest.json'),JSON.stringify(manifest,null,2)+'\n');
await writeFile(path.join(output,'patch-notes.md'),'# Tactix '+version+'\n\n'+history[0].notes.map(line=>'- '+line).join('\n')+'\n');
console.log('Instalador e manifesto prontos: '+output);
