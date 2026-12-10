import {mkdir, readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';

const port = 1428;
const packagedToken=process.env.TACTIX_DEMO_TOKEN;
const installedOrigin='http://tauri.localhost';
const root = new URL('./ui/', import.meta.url);
const assets = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/desktop.css', 'text/css; charset=utf-8'],
  ['/settings/index.js', 'text/javascript; charset=utf-8'],
  ['/settings/release-history.json', 'application/json; charset=utf-8'],
  ['/faceit/index.js', 'text/javascript; charset=utf-8'],
  ['/demo/index.js', 'text/javascript; charset=utf-8'],
  ['/demo/transport.js', 'text/javascript; charset=utf-8'],
  ['/dashboard-analysis.js', 'text/javascript; charset=utf-8'],
  ['/demo/replay.js', 'text/javascript; charset=utf-8'],
  ['/demo/annotations.js', 'text/javascript; charset=utf-8'],
  ['/PulsoIcon-LICENSE.txt', 'text/plain; charset=utf-8'],
]);
const watched = [...assets.keys()].filter(name=>!name.endsWith('.txt'));
const demoLimit = 512 * 1024 * 1024;
const avatarCache = new Map<string,string>();
let demoBusy = false;
let library:Promise<Database>|undefined;
function openDemoLibrary(){
  return library??=(async()=>{
    const parent=process.env.LOCALAPPDATA;
    if(!parent)throw Error('Pasta de dados local do Windows indisponível.');
    const folder=join(parent,'local.cs2.analytics');
    await mkdir(folder,{recursive:true});
    const db=new Database(join(folder,'demo-library.sqlite'),{create:true});
    db.exec(`CREATE TABLE IF NOT EXISTS demos (
      id TEXT PRIMARY KEY, filename TEXT NOT NULL, map TEXT NOT NULL,
      imported_at TEXT NOT NULL, rounds INTEGER NOT NULL, score TEXT, result TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS demo_replay_rounds (
      demo_id TEXT NOT NULL, round INTEGER NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY (demo_id,round)
    )`);
    return db;
  })().catch(error=>{library=undefined;throw error});
}
const reload = `<script>(()=>{let previous;let checking=false;async function check(){if(checking)return;checking=true;try{const response=await fetch('/__revision',{cache:'no-store'});if(!response.ok)return;const current=await response.text();if(previous&&previous!==current)location.reload();previous=current;}catch{}finally{checking=false}}void check();setInterval(check,350)})();</script>`;

const server=Bun.serve({
  hostname: '127.0.0.1', port:packagedToken?0:port,
  maxRequestBodySize: demoLimit,
  idleTimeout: 120,
  async fetch(request) {
    if(!packagedToken)return respond(request);
    if(request.headers.get('origin')!==installedOrigin)return new Response(null,{status:403});
    const headers={
      'Access-Control-Allow-Origin':installedOrigin,
      'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type, X-Tactix-Demo, X-Tactix-Demo-Name, X-Tactix-Session',
      'Vary':'Origin',
    };
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.headers.get('x-tactix-session')!==packagedToken)return new Response(null,{status:403,headers});
    const response=await respond(request);
    for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
    return response;
  }
});

async function respond(request:Request){
    const pathname = new URL(request.url).pathname;
    const name = pathname === '/' ? '/index.html' : pathname;
    const headers = {'Cache-Control':'no-store'};
    if(/^\/demo\/equipment\/(?:[a-z0-9_]+\.svg|icons\.json)$/.test(name)&&request.method==='GET'){
      const file=Bun.file(new URL(name.slice(1),root));
      return (await file.exists())?new Response(file,{headers:{
        'Content-Type':name.endsWith('.svg')?'image/svg+xml':'application/json',
        'Cache-Control':'private, max-age=3600','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'",
      }}):new Response(null,{status:404,headers});
    }
    if(/^\/demo\/maps\/de_[a-z0-9_]+\.(?:png|txt|webp)$/.test(name)&&request.method==='GET'){
      const file=Bun.file(new URL(name.slice(1),root));
      if(await file.exists())return new Response(file,{headers:{'Content-Type':name.endsWith('.txt')?'text/plain; charset=utf-8':name.endsWith('.webp')?'image/webp':'image/png'}});
      return new Response(null,{status:404,headers});
    }
    const replayPath=name.match(/^\/__demo-replay\/([a-f\d]{64})\/(\d{1,3})$/);
    if(replayPath&&request.method==='GET'){
      if(!packagedToken&&request.headers.get('sec-fetch-site')!=='same-origin')return new Response(null,{status:403,headers});
      const db=await openDemoLibrary();
      const row=db.query<{payload:string},[string,number]>('SELECT payload FROM demo_replay_rounds WHERE demo_id=? AND round=?').get(replayPath[1],Number(replayPath[2]));
      return row?new Response(row.payload,{headers:{...headers,'Content-Type':'application/json; charset=utf-8'}}):
        Response.json({error:'Este round ainda não tem replay salvo. Importe novamente a demo original.'},{status:404,headers});
    }
    const steamId = name.match(/^\/__demo-avatar\/(7656119\d{10})$/)?.[1];
    if (steamId&&request.method==='GET') {
      if (!packagedToken&&request.headers.get('sec-fetch-site')!=='same-origin') return new Response(null,{status:403,headers});
      let url = avatarCache.get(steamId);
      if (!url) {
        try {
          const profile = await fetch('https://steamcommunity.com/profiles/'+steamId+'/?xml=1',{
            redirect:'error',signal:AbortSignal.timeout(5000),
          });
          if (!profile.ok) return new Response(null,{status:404,headers});
          url=(await profile.text()).match(/<avatarMedium><!\[CDATA\[(https:\/\/avatars\.(?:akamai\.)?steamstatic\.com\/[0-9a-f]{40}_medium\.jpg)\]\]><\/avatarMedium>/i)?.[1];
          if (url) avatarCache.set(steamId,url);
        } catch {}
      }
      if (!url) return new Response(null,{status:404,headers});
      try {
        const picture=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
        if(picture.ok&&picture.headers.get('content-type')?.startsWith('image/jpeg')){
          return new Response(picture.body,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, max-age=86400'}});
        }
      } catch {}
      return new Response(null,{status:404,headers});
    }
    const demoId=name.match(/^\/__demo-library\/([a-f\d]{64})$/)?.[1];
    if((name==='/__demo-library'||demoId)&&request.method==='GET'){
      if(!packagedToken&&request.headers.get('sec-fetch-site')!=='same-origin')return new Response(null,{status:403,headers});
      try{
        const db=await openDemoLibrary();
        if(demoId){
          const row=db.query<{id:string,filename:string,result:string},[string]>('SELECT id,filename,result FROM demos WHERE id=?').get(demoId);
          if(!row)return Response.json({error:'Essa demo não está na biblioteca.'},{status:404,headers});
          const result=JSON.parse(row.result);
          const replay=db.query<{rounds:number,economy:number|null,coordinates:number|null},[string]>(`SELECT count(*) AS rounds,
            max(CASE WHEN json_type(payload,'$.frames[0][1][0][16]') IN ('integer','real') THEN 1 ELSE 0 END) AS economy,
            max(CASE WHEN json_array_length(payload,'$.flights')>0 THEN 1 ELSE 0 END) AS coordinates
            FROM demo_replay_rounds WHERE demo_id=?`).get(demoId);
          const hasRadar=/^de_[a-z0-9_]+$/.test(result.map)&&await Bun.file(new URL('demo/maps/'+result.map+'.txt',root)).exists();
          const replayReady=Boolean(replay?.rounds);
          const capabilities={economy:Boolean(replay?.economy),map:hasRadar&&replayReady&&
            (Boolean(replay?.coordinates)||result.players?.some((player:{d:number})=>player.d>0))};
          return Response.json({id:row.id,filename:row.filename,result,replayReady,capabilities},{headers});
        }
        const records=db.query<{replayReady:number},[]>('SELECT id,filename,map,rounds,score,imported_at, EXISTS(SELECT 1 FROM demo_replay_rounds WHERE demo_id=demos.id) AS replayReady FROM demos ORDER BY imported_at DESC,id').all();
        return Response.json(records.map(({replayReady,...record})=>({...record,replayReady:Boolean(replayReady)})),{headers});
      }catch(error){
        console.error('Biblioteca de demos:',error);
        return Response.json({error:'Não foi possível abrir a biblioteca de demos.'},{status:500,headers});
      }
    }
    if (name === '/__demo-analysis') {
      const origin = packagedToken?installedOrigin:'http://127.0.0.1:'+port;
      if (request.method !== 'POST'||request.headers.get('origin') !== origin||
          request.headers.get('x-tactix-demo') !== '1'||request.headers.get('content-type') !== 'application/octet-stream') {
        return Response.json({error:'Importação disponível dentro do Tactix.'},{status:403,headers});
      }
      const size = Number(request.headers.get('content-length'));
      if (!size||size>demoLimit) return Response.json({error:'Selecione uma demo de até 512 MiB.'},{status:413,headers});
      let filename:string;
      try{
        filename=decodeURIComponent(request.headers.get('x-tactix-demo-name')||'');
        if(filename.length>255||!/^.+\.dem$/i.test(filename)||/[\\/\x00-\x1f]/.test(filename))throw Error();
      }catch{return Response.json({error:'Nome de arquivo .dem inválido.'},{status:400,headers})}
      if (demoBusy) return Response.json({error:'Já existe uma demo em análise.'},{status:409,headers});
      demoBusy = true;
      let worker:Worker|undefined;
      try {
        const buffer = await request.arrayBuffer();
        const id=new Bun.CryptoHasher('sha256').update(buffer).digest('hex');
        const parser = new Worker(new URL('./demo-worker.mjs',import.meta.url).href);
        worker = parser;
        type ReplayRound={number:number,frames:unknown[]};
        const parsed = await new Promise<{result?:{map:string,rounds:unknown[],score:number[]|null},replay?:ReplayRound[],replayError?:string,error?:string}>((resolve,reject)=>{
          parser.onmessage = event=>resolve(event.data);
          parser.onerror = event=>reject(Error(event.message));
          parser.postMessage(buffer,[buffer]);
        });
        if(!parsed.result)return Response.json({error:parsed.error},{status:422,headers});
        const result=parsed.result;
        const db=await openDemoLibrary();
        const replay=parsed.replay??[];
        const replayReady=replay.some(round=>round.frames.length>0);
        db.transaction(()=>{
          db.query(`INSERT INTO demos(id,filename,map,imported_at,rounds,score,result) VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET filename=excluded.filename,map=excluded.map,imported_at=excluded.imported_at,
          rounds=excluded.rounds,score=excluded.score,result=excluded.result`).run(
              id,filename,result.map,new Date().toISOString(),result.rounds.length,result.score?.join(' × ')??null,JSON.stringify(result));
          if(replayReady){
            db.query('DELETE FROM demo_replay_rounds WHERE demo_id=?').run(id);
            const save=db.query('INSERT INTO demo_replay_rounds(demo_id,round,payload) VALUES(?,?,?)');
            for(const round of replay)if(round.frames.length)save.run(id,round.number,JSON.stringify(round));
          }
        })();
        const previouslySaved=Boolean(db.query('SELECT 1 FROM demo_replay_rounds WHERE demo_id=? LIMIT 1').get(id));
        return Response.json({id,filename,result,replayReady:replayReady||previouslySaved,replayError:parsed.replayError},{headers});
      } catch (error) {
        console.error('Demo:',error);
        return Response.json({error:'Falha no leitor local de demos.'},{status:500,headers});
      } finally {
        worker?.terminate();
        demoBusy = false;
      }
    }
    if (name === '/__revision') {
      const times = await Promise.all(watched.map(file=>stat(new URL(file.slice(1),root))));
      return new Response(times.map(file=>file.mtimeMs).join(':'),{headers});
    }
    const type = assets.get(name);
    if (!type) return new Response('Not found',{status:404});
    const body = await readFile(new URL(name.slice(1),root),'utf8');
    return new Response(name === '/index.html' ? body+reload : body,{headers:{...headers,'Content-Type':type}});
}
console.log(packagedToken?String(server.port):'Bun: http://127.0.0.1:'+port+' (recarregamento ao salvar a interface)');

