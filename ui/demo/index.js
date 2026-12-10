let demo=null;
let filename='';
let message='';
let busy=false;
let selection='';
let container;
let recordId='';
let replayReady=false;
let view='stats';
let stopReplay;
let radar;
let icon;
let showAvatars=false;
let records=null;
let listing=false;

const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=(value,digits=0,suffix='')=>value==null?'—':value.toLocaleString('pt-BR',{minimumFractionDigits:digits,maximumFractionDigits:digits})+suffix;
const columns=[
 ['Jogador',''],['Abates','Abates contra adversários'],['Assist.','Assistências'],['Mortes','Mortes'],['K/D','Abates por morte'],
 ['HS%','Percentual de abates com headshot'],['Sobreviveu','Rounds jogados em que sobreviveu'],['Multikills','Rounds com dois ou mais abates'],
 ['KAST','Rounds com kill, assistência, sobrevivência ou morte trocada em até 5 segundos'],['Dano / ADR','Dano total contra adversários e média por round jogado']
];
const sides=[{id:2,label:'TR inicial',key:'tr',color:'#f2a15c'},{id:3,label:'CT inicial',key:'ct',color:'#78b8ff'}];
const initials=name=>[...name.trim()].slice(0,2).join('').toUpperCase();
function avatar(player){
 const id=showAvatars&&/^7656119\d{10}$/.test(player.id)?player.id:'';
 return '<span class="demo-avatar" aria-hidden="true"><span>'+esc(initials(player.name))+'</span>'+
  (id?'<img data-demo-avatar="'+id+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'</span>';
}

function roster(side,index){
 const members=demo.players.filter(player=>player.team===side.id);
 const team=demo.teams?.[side.id];
 return '<section class="demo-team demo-team-'+side.key+'"><h2><span>'+(team?esc(team)+' <small>'+side.label+'</small>':side.label)+'</span>'+ (demo.score?'<strong aria-label="'+demo.score[index]+' rounds vencidos">'+demo.score[index]+'</strong>':'')+'</h2>'+
 '<div class="demo-table"><table><thead><tr>'+columns.map(([label,help])=>'<th scope="col" title="'+esc(help)+'">'+label+'</th>').join('')+'</tr></thead><tbody>'+
 members.map(p=>{
  const ratio=p.kdr==null?(p.k&&!p.d?'∞':'—'):fmt(p.kdr,2);
  const tone=ratio==='—'?'':p.kdr===null||p.kdr>=1?'good':'bad';
  return '<tr><th scope="row"><button class="demo-player" data-player="'+esc(p.id)+'" aria-controls="demo-detail" aria-pressed="'+(selection===p.id)+'">'+avatar(p)+'<span>'+esc(p.name)+'</span></button></th>'+
   [p.k,p.a,p.d].map(value=>'<td>'+value+'</td>').join('')+'<td><strong class="'+tone+'">'+ratio+'</strong></td>'+
   '<td>'+fmt(p.hsPercent,1,'%')+'</td><td>'+fmt(p.survived)+(p.survived==null?'':' <small>('+fmt(100*p.survived/p.rounds,0,'%)')+'</small>')+'</td>'+
   '<td>'+fmt(p.multikills)+'</td><td>'+fmt(p.kast,1,'%')+'</td><td>'+fmt(p.damage)+' <small>· '+fmt(p.adr,1)+' ADR</small></td></tr>';
 }).join('')+'</tbody></table></div></section>';
}

function playerDetail(){
 const player=demo.players.find(p=>p.id===selection)||demo.players[0];
 const side=sides.find(side=>side.id===player.team);
 const team=demo.players.filter(p=>p.team===player.team);
 const share=(label,key)=>{
  const total=team.reduce((sum,p)=>sum+p[key],0);
  return {label,share:total?100*player[key]/total:null};
 };
 const categories=[share('Abates','k'),share('Dano','damage'),share('Abertura','openingKills'),
  share('Trocas','trades'),share('Clutch','clutchWins'),demo.flashAvailable?share('Flashes','enemyFlashes'):{label:'Flashes',share:null}];
 const stats=[
  ['Aberturas',player.openingKills+' / '+player.openingDeaths,'Primeiro abate / primeira morte'],
  ['Trocas',player.trades,'Abates que vingaram um aliado em até 5 segundos'],
  ['Clutches',player.clutchWins+' / '+player.clutchAttempts,'Vitórias / situações como último vivo'],
  ['Flashes',player.flashThrown,'Flashes detonadas'],
  ['Inimigos cegados',demo.flashAvailable?player.enemyFlashes:'—','Ocorrências de cegueira causadas aos adversários'],
  ['Bangado',demo.flashAvailable?player.flashed:'—','Ocorrências de cegueira sofridas'],
  ['Assist. flash',player.flashAssists,'Assistências por flash'],
  ['Plant / Defuse',player.plants+' / '+player.defuses,'Bombas plantadas / desarmadas']
 ];
 const byRound=new Map(player.roundStats.map(r=>[r.round,r]));
 const maxDamage=Math.max(1,...player.roundStats.map(r=>r.damage));
 const rounds=demo.rounds.map(({round})=>{
  const record=byRound.get(round);
  const title='Round '+round+(record?' · '+record.damage+' de dano · '+record.k+' K / '+record.d+' D / '+record.a+' A':' · sem registro de participação');
  return '<div title="'+title+'" aria-label="'+title+'" tabindex="0"><i style="--bar:'+100*(record?.damage??0)/maxDamage+'%"></i><small>'+round+'</small></div>';
 }).join('');
 return '<section class="demo-detail demo-team-'+side.key+'"><div class="demo-detail-heading">'+avatar(player)+'<div><h2>'+esc(player.name)+'</h2><p class="demo-sub">'+side.label+' · '+player.rounds+' rounds jogados</p></div></div>'+
  '<div class="demo-charts"><section class="demo-chart-card"><h3>Perfil de desempenho</h3><div class="demo-profile-chart"><div class="demo-profile-plot">'+radar(categories,{color:side.color})+'</div>'+
   '<dl class="demo-radar-values">'+categories.map(({label,share})=>'<div><dt>'+label+'</dt><dd>'+fmt(share,1,'%')+'</dd></div>').join('')+'</dl></div></section>'+
  '<section class="demo-chart-card"><h3>Dano por round</h3><div class="demo-rounds">'+rounds+'</div><dl class="demo-breakdown">'+stats.map(([label,value,help])=>'<div title="'+help+'"><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl></section></div></section>';
}

function render(){
 if(!container?.isConnected)return;
 stopReplay?.();stopReplay=undefined;
 const controls=demo?'':
  '<div class="demo-library-head"><div><h2>Biblioteca de demos</h2><p class="demo-sub">'+(records?.length?records.length+' '+(records.length===1?'análise salva':'análises salvas'):'Demos de CS2 analisadas neste computador')+'</p></div>'+(records?.length?fileButton():'')+'</div>';
 container.innerHTML=controls+'<p class="demo-status" role="status">'+esc(message)+'</p>'+
  (demo?'<div class="demo-match-heading"><button type="button" class="demo-back" aria-label="Voltar às demos">Demos</button><div class="demo-match-title"><h2>'+esc(mapName(demo.map))+'</h2><p class="demo-sub">'+esc(filename)+' · '+demo.rounds.length+' rounds · '+demo.players.length+' jogadores</p></div>'+
   (view==='stats'?'<button type="button" class="demo-steam" aria-pressed="'+showAvatars+'" title="Busca somente os avatares públicos na Steam">'+
   (showAvatars?'Ocultar fotos da Steam':'Mostrar fotos da Steam')+'</button>':'')+'</div>'+
   '<div class="demo-modes" aria-label="Visualização da demo"><button type="button" data-view="stats" aria-pressed="'+(view==='stats')+'">Estatísticas</button>'+
   '<button type="button" data-view="replay" aria-pressed="'+(view==='replay')+'">Replay 2D</button></div>'+
   (view==='replay'?(replayReady?'<section id="demo-replay" aria-label="Replay 2D"></section>':
    '<section class="demo-empty"><div class="demo-empty-icon">'+icon('gamepad-2')+'</div><h3>Preparar replay 2D</h3>'+
    '<p>Selecione o arquivo .dem original para extrair posições e eventos desta partida e salvar o replay na biblioteca.</p>'+fileButton('Selecionar demo original')+'</section>'):
   '<div class="demo-scoreboards">'+sides.map(roster).join('')+'</div><div id="demo-detail">'+playerDetail()+'</div>'+
   (demo.rosterComplete?'':'<p class="demo-sub">Participação por round incompleta. ADR e KAST indisponíveis.</p>')+
   (demo.flashAvailable&&demo.inferredFlashes?'<p class="demo-sub">Flashes estimadas pelas mudanças no tempo de cegueira a cada detonação.</p>':'')):libraryMarkup());
 for(const input of container.querySelectorAll('input[type=file]'))input.onchange=event=>{const file=event.target.files[0];if(file)void load(file)};
 loadDemoAvatars(container);
 const replay=container.querySelector('#demo-replay');
 if(replay)void import('./replay.js').then(module=>{
  if(replay.isConnected)stopReplay=module.mountReplay(replay,{id:recordId,map:demo.map,rounds:demo.rounds});
 }).catch(()=>{if(replay.isConnected)replay.textContent='Não foi possível abrir o visualizador 2D.'});
}

const mapName=map=>map.replace(/^de_/,'').replace(/_/g,' ').replace(/^./,char=>char.toUpperCase());
const fileButton=(label='Adicionar demo')=>'<label class="demo-file">'+icon('upload')+'<span>'+(busy?'Analisando…':label)+'</span><input type="file" aria-label="'+label+'" accept=".dem" '+(busy?'disabled':'')+'></label>';
function libraryMarkup(){
 if(!records)return '<p class="demo-sub">'+(listing?'Carregando biblioteca…':'')+'</p>';
 if(!records.length)return '<section class="demo-empty"><div class="demo-empty-icon">'+icon('gamepad-2')+'</div><h3>Sua primeira análise começa aqui</h3><p>Arraste um arquivo .dem para esta área ou selecione uma gravação de CS2. A análise ficará salva nesta biblioteca.</p>'+fileButton()+'</section>';
 return '<section class="demo-library" aria-label="Demos adicionadas">'+records.map(record=>
  '<button type="button" class="demo-record" data-record="'+record.id+'" '+(busy?'disabled':'')+'>'+
  '<span class="demo-record-icon">'+icon('gamepad-2')+'</span><span><strong>'+esc(record.filename)+'</strong><small>'+esc(mapName(record.map))+' · '+record.rounds+' rounds</small></span>'+
  '<span class="demo-record-score">'+esc(record.score||'—')+'</span><time datetime="'+esc(record.imported_at)+'">'+new Date(record.imported_at).toLocaleDateString('pt-BR')+'</time><span class="demo-record-arrow" aria-hidden="true"></span></button>'
 ).join('')+'</section>';
}

async function refreshLibrary(){
 if(listing)return;
 listing=true;render();
 try{
  const response=await demoFetch('/__demo-library');
  const data=await response.json();
  if(!response.ok)throw Error(data.error);
  records=data;
 }catch{message='Não foi possível carregar a biblioteca de demos.'}
 finally{listing=false;render()}
}

function showRecord(record,target='stats'){
 demo=record.result;recordId=record.id;replayReady=record.replayReady;view=target;
 filename=record.filename;selection=demo.players[0].id;message=record.replayReady?'':(record.replayError||'');
 render();
 container?.closest('main')?.scrollTo(0,0);
 container?.querySelector('.demo-back')?.focus({preventScroll:true});
}

async function openRecord(id,target='stats'){
 if(busy)return;
 busy=true;message='Abrindo análise…';render();
 try{
  const response=await demoFetch('/__demo-library/'+id);
  const data=await response.json();
  if(!response.ok)throw Error(data.error);
  showRecord(data,target);
 }catch(error){demo=null;message=error.message}
 finally{busy=false;if(!demo)render()}
}

async function load(file){
 if(!/\.dem$/i.test(file.name)){message='Selecione um arquivo .dem de CS2.';render();return}
 if(busy)return;
 const replayRequested=Boolean(demo&&view==='replay');
 busy=true;message='Analisando '+file.name+'…';render();
 try{
  const response=await demoFetch('/__demo-analysis',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Tactix-Demo':'1','X-Tactix-Demo-Name':encodeURIComponent(file.name)},body:file});
  const data=await response.json();
  if(!response.ok)throw Error(data.error);
  busy=false;
  showRecord(data,replayRequested?'replay':'stats');
 }catch(error){
  message=error instanceof SyntaxError?'Reinicie o modo desenvolvedor para carregar o leitor de demos.':error.message;
  busy=false;render();
 }
}

export function mount(element,renderRadar,renderIcon,{file,replay=false}={}){
 container=element;
 radar=renderRadar;
 icon=renderIcon;
 element.addEventListener('error',event=>{if(event.target.matches?.('.demo-avatar img'))event.target.remove()},true);
 element.onclick=event=>{
  if(event.target.closest('.demo-back')){
   demo=null;message='';void refreshLibrary();
   return;
  }
  const mode=event.target.closest('[data-view]');
  if(mode&&mode.dataset.view!==view){
   view=mode.dataset.view;render();
   element.querySelector('[data-view="'+view+'"]')?.focus({preventScroll:true});
   return;
  }
  if(event.target.closest('.demo-steam')){
   showAvatars=!showAvatars;render();element.querySelector('.demo-steam')?.focus({preventScroll:true});return;
  }
  const record=event.target.closest('[data-record]');
  if(record){void openRecord(record.dataset.record);return}
  const button=event.target.closest('[data-player]');
  if(!button)return;
  const detail=element.querySelector('#demo-detail');
  if(selection!==button.dataset.player){
   selection=button.dataset.player;
   for(const control of element.querySelectorAll('.demo-player'))control.setAttribute('aria-pressed',String(control.dataset.player===selection));
   detail.innerHTML=playerDetail();
   loadDemoAvatars(detail);
  }
  const heading=detail.querySelector('h2');
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
  detail.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 };
 element.ondragover=event=>{
  if(demo||busy||!event.dataTransfer.types.includes('Files'))return;
  event.preventDefault();element.classList.add('demo-dropping');
 };
 element.ondragleave=event=>{if(!element.contains(event.relatedTarget))element.classList.remove('demo-dropping')};
 element.ondrop=event=>{
  event.preventDefault();element.classList.remove('demo-dropping');
  if(!demo&&event.dataTransfer.files[0])void load(event.dataTransfer.files[0]);
 };
 if(replay&&demo)view='replay';
 render();
 if(file)void load(file);
 else if(!demo)void refreshLibrary().then(()=>{
  if(replay&&element.isConnected){
   const record=records.find(item=>item.replayReady);
   if(record)void openRecord(record.id,'replay');
  }
 });
}
import {demoFetch,loadDemoAvatars} from './transport.js';

