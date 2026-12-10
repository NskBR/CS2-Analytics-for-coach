const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=(v,digits=0,suffix='')=>Number.isFinite(v)?v.toLocaleString('pt-BR',{maximumFractionDigits:digits,minimumFractionDigits:digits})+suffix:'—';
const pct=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0?100*a/b:null;
const ratio=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0?a/b:null;
const sum=(rows,key)=>rows.some(p=>Number.isFinite(p[key]))?rows.reduce((n,p)=>n+(p[key]??0),0):null;
const money=v=>Number.isFinite(v)?'$'+fmt(v):'—';
const card=(title,body)=>'<section class="analysis-card"><h2>'+esc(title)+'</h2>'+body+'</section>';
const note=text=>'<p class="analysis-note" role="status">'+esc(text)+'</p>';
const scoreModes=['Geral','Mira','Trocas','Utilitários','Duelos de abertura'];
const sideColor={2:'#e7a064',3:'#73b8f8'};
const groupLabel=(demo,id)=>demo.teams?.[id]||(id===2?'TR inicial':'CT inicial');
const roundCache=new Map();
let chosenDemo='',scoreMode='Geral',mapType='death',mapRound='',pair=['',''];

async function fetchJson(path){
 const response=await demoFetch(path);
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Não foi possível carregar os dados.');
 return data;
}

function externalGroups(matches,profile){
 const grouped=new Map();
 for(const match of matches)for(const stat of match.stats){
  const rows=grouped.get(stat.name)||[];
  rows.push({...stat,rounds:match.won+match.lost});
  grouped.set(stat.name,rows);
 }
 const players=[...grouped].map(([name,stats])=>{
  const k=sum(stats,'k'),d=sum(stats,'d'),hs=sum(stats,'headshots');
  const rated=(field,derive)=>{
   const covered=stats.map(s=>[derive?derive(s):s[field],s.rounds]).filter(([v,r])=>Number.isFinite(v)&&r>0);
   const rounds=covered.reduce((n,[,r])=>n+r,0);
   return rounds?covered.reduce((n,[v,r])=>n+v*r,0)/rounds:null;
  };
  return {id:name,name,k,d,a:sum(stats,'assists'),hs,
   hsPercent:pct(hs,stats.filter(s=>Number.isFinite(s.headshots)).reduce((n,s)=>n+s.k,0)),
   damage:sum(stats.map(s=>({...s,damage:s.damage??(s.adr==null?null:s.adr*s.rounds)})),'damage'),
   adr:rated('adr',s=>s.adr??ratio(s.damage,s.rounds)),kast:rated('kastPercent',s=>s.kastPercent??pct(s.kast,s.rounds)),
   rating:rated('rating'),openingKills:sum(stats,'openingWins'),openingAttempts:sum(stats,'openingAttempts'),
   trades:sum(stats,'tradeWins'),tradeAttempts:sum(stats,'tradeAttempts'),clutchWins:sum(stats,'clutchWins'),
   clutchAttempts:sum(stats,'clutchAttempts'),flashThrown:sum(stats,'flashes'),enemyFlashes:sum(stats,'flashSuccesses'),
   utilityDamage:sum(stats,'utilityDamage'),role:stats.find(s=>s.role&&s.role!=='—')?.role};
 }).sort((a,b)=>(b.rating??-1)-(a.rating??-1)||b.k-a.k);
 return [{label:profile||'Jogadores no recorte',players}];
}

function demoGroups(demo){
 return [2,3].map(side=>({label:groupLabel(demo,side),side,players:demo.players.filter(p=>p.team===side)}));
}

const stat=(key,label,digits=0,suffix='')=>({key,label,read:p=>p[key],display:p=>fmt(p[key],digits,suffix)});
const column=(key,label,read,display)=>({key,label,read,display});
const scoreColumns={
 Geral:[stat('k','Abates'),stat('a','Assist.'),stat('d','Mortes'),column('kd','K/D',p=>ratio(p.k,p.d),p=>p.k>0&&p.d===0?'∞':fmt(ratio(p.k,p.d),2)),
  stat('hsPercent','HS%',1,'%'),stat('survived','Sobreviveu'),stat('multikills','Multikills'),stat('rating','Rating',2),stat('kast','KAST',1,'%'),
  column('adr','Dano / ADR',p=>p.adr,p=>[fmt(p.damage),fmt(p.adr,1,' ADR')].filter(v=>v!=='—').join(' · ')||'—')],
 Mira:[stat('hs','Abates com HS'),stat('hsPercent','HS%',1,'%')],
 Trocas:[stat('trades','Trocas concluídas'),stat('tradeAttempts','Tentativas'),column('tradeRate','Conversão',p=>pct(p.trades,p.tradeAttempts),p=>fmt(pct(p.trades,p.tradeAttempts),1,'%'))],
 'Duelos de abertura':[stat('openingKills','Primeiros abates'),stat('openingDeaths','Primeiras mortes'),
  column('openingAttempts','Duelos',p=>p.openingAttempts??(Number.isFinite(p.openingKills)&&Number.isFinite(p.openingDeaths)?p.openingKills+p.openingDeaths:null),
   p=>fmt(p.openingAttempts??(Number.isFinite(p.openingKills)&&Number.isFinite(p.openingDeaths)?p.openingKills+p.openingDeaths:null)))],
 'Utilitários':[stat('flashThrown','Flashes'),stat('flashAssists','Assist. flash'),stat('enemyFlashes','Inimigos cegados'),stat('flashed','Vezes cegado'),stat('utilityDamage','Dano de utilitários')]
};
let sortKey='',sortDirection=-1;

function scoreTable(groups,mode){
 const columns=scoreColumns[mode].filter(c=>groups.some(g=>g.players.some(p=>Number.isFinite(c.read(p))||c.display(p)==='∞')));
 if(!columns.length)return note('A fonte selecionada não informou estas métricas no recorte atual.');
 const ranked=sortKey?columns.find(c=>c.key===sortKey):null;
 return '<div class="analysis-scoreboard">'+groups.map(group=>{
  const players=ranked?[...group.players].sort((a,b)=>{
   const x=ranked.read(a),y=ranked.read(b);
   if(!Number.isFinite(x))return Number.isFinite(y)?1:0;
   if(!Number.isFinite(y))return -1;
   return (x-y)*sortDirection;
  }):group.players;
  return '<div class="analysis-table-wrap"><table><thead><tr><th scope="col" style="--team-color:'+(sideColor[group.side]||'#d7e4f4')+'">'+esc(group.label)+'</th>'+
   columns.map(c=>'<th scope="col" '+(ranked===c?'aria-sort="'+(sortDirection===1?'ascending':'descending')+'"':'')+'><button type="button" data-sort="'+c.key+'">'+esc(c.label)+(ranked===c?(sortDirection===1?' ↑':' ↓'):'')+'</button></th>').join('')+
   '</tr></thead><tbody>'+players.map(p=>'<tr><th scope="row">'+(group.side?esc(p.name):'<button type="button" class="link" data-player="'+esc(p.name)+'">'+esc(p.name)+'</button>')+'</th>'+columns.map(c=>'<td>'+esc(c.display(p))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 }).join('')+'</div>';
}

function scoreboard(groups){
 const visible=scoreModes.filter(mode=>scoreColumns[mode].some(c=>groups.some(g=>g.players.some(p=>Number.isFinite(c.read(p))||c.display(p)==='∞'))));
 if(!visible.includes(scoreMode)){scoreMode=visible[0]||'Geral';sortKey=''}
 return '<div class="analysis-subtabs" aria-label="Categorias do placar">'+visible.map(mode=>'<button type="button" data-mode="'+mode+'" aria-pressed="'+(mode===scoreMode)+'">'+mode+'</button>').join('')+
  '</div><div id="analysis-score-content">'+scoreTable(groups,scoreMode)+'</div>'+
  (scoreMode==='Mira'?note('HS% mede a proporção de abates com headshot. A precisão de disparos precisa de dados adicionais da fonte.'):'');
}

function identities(groups){
 return groups.flatMap((g,index)=>g.players.map(p=>({...p,optionId:index+':'+p.id,side:g.side})));
}

function confrontation(groups,details){
 const all=identities(groups);
 if(!all.length)return note('Sem jogadores para comparar.');
 const left=all.find(p=>p.optionId===pair[0])||all[0];
 const right=all.find(p=>p.optionId===pair[1]&&p!==left)||all.find(p=>p!==left&&p.side!==left.side)||all.find(p=>p!==left);
 const options=(current,other)=>all.filter(p=>p!==other).map(p=>'<option value="'+esc(p.optionId)+'" '+(p===current?'selected':'')+'>'+esc(p.name)+'</option>').join('');
 if(!right)return note('São necessários pelo menos dois jogadores no recorte.');
 const direct=details&&left.side!==right.side?[left,right].map((p,i)=>details.rounds.reduce((n,r)=>n+r.kills.filter(e=>e.attacker===p.id&&e.victim===[right,left][i].id).length,0)):null;
 const fields=[stat('rating','Rating',2),stat('adr','ADR',1),stat('kast','KAST',1,'%'),stat('k','Abates'),stat('d','Mortes'),stat('a','Assistências'),stat('openingKills','Aberturas vencidas'),stat('trades','Trocas')].filter(c=>[left,right].some(p=>Number.isFinite(c.read(p))));
 return '<div class="analysis-pair"><label>Jogador A<select data-compare-index="0">'+options(left,right)+'</select></label><label>Jogador B<select data-compare-index="1">'+options(right,left)+'</select></label></div>'+
  (direct?'<div class="analysis-duel"><strong>'+direct[0]+'</strong><span>Abates no confronto direto</span><strong>'+direct[1]+'</strong></div>':note('Comparação das métricas individuais disponíveis no recorte.'))+
  '<div class="analysis-table-wrap"><table><thead><tr><th>Métrica</th><th>'+esc(left.name)+'</th><th>'+esc(right.name)+'</th></tr></thead><tbody>'+
  fields.map(c=>'<tr><th scope="row">'+c.label+'</th><td>'+c.display(left)+'</td><td>'+c.display(right)+'</td></tr>').join('')+'</tbody></table></div>';
}

function summaryTable(title,groups,columns,missing){
 const available=columns.filter(c=>groups.some(g=>g.players.some(p=>Number.isFinite(c.read(p)))));
 if(!available.length)return card(title,note(missing));
 return card(title,'<div class="analysis-table-wrap"><table><thead><tr><th>Jogador</th>'+available.map(c=>'<th>'+c.label+'</th>').join('')+
  '</tr></thead><tbody>'+groups.flatMap(group=>group.players.map(p=>'<tr><th scope="row">'+esc(p.name)+'</th>'+
  available.map(c=>'<td>'+esc(c.display(p))+'</td>').join('')+'</tr>')).join('')+'</tbody></table></div>');
}

function frameAt(frames,tick){
 let low=0,high=frames.length-1;
 while(low<high){const mid=Math.ceil((low+high)/2);if(frames[mid][0]<=tick)low=mid;else high=mid-1}
 return frames[low]?.[1]||[];
}

function summarizeRound(round,sideById){
 const buy=round.frames.find(([tick])=>tick>=round.liveAt)?.[1]||[];
 const economy=[2,3].map(side=>{
  const players=buy.filter(p=>sideById.get(p[0])===side);
  return [16,17,18].map(index=>players.length&&players.every(p=>Number.isFinite(p[index]))?
   players.reduce((n,p)=>n+p[index],0):null);
 });
 const kills=round.marks.filter(m=>m.type==='death').map(m=>{
  const previous=frameAt(round.frames,Math.max(0,m.t-1));
  const shooter=previous.find(p=>m.attackerId?p[0]===m.attackerId:p[1]===m.attacker);
  return {victim:m.id,attacker:m.attackerId||shooter?.[0],point:previous.find(p=>p[0]===m.id)?.slice(3,6),origin:shooter?.slice(3,6)};
 });
 const utility=(round.flights||[]).map(f=>({type:f.type,point:f.points.at(-1)?.slice(1,4)})).filter(f=>f.point);
 return {number:round.number,economy,kills,utility};
}

function demoDetails(id,demo){
 if(!roundCache.has(id)){
  const work=(async()=>{
   const sideById=new Map(demo.players.map(p=>[p.id,p.team]));
   const rounds=[];
   for(let i=0;i<demo.rounds.length;i+=4){
    const results=await Promise.all(demo.rounds.slice(i,i+4).map(async ({round})=>
     summarizeRound(await fetchJson('/__demo-replay/'+id+'/'+round),sideById)));
    rounds.push(...results);
   }
   return {rounds};
  })().catch(error=>{roundCache.delete(id);throw error});
  if(roundCache.size>=4)roundCache.delete(roundCache.keys().next().value);
  roundCache.set(id,work);
 }
 return roundCache.get(id);
}

function economy(details,groups){
 const max=Math.max(1,...details.rounds.flatMap(r=>r.economy.map(side=>side[0]||0)));
 if(max===1)return card('Economia por rodada',note('Reimporte a demo para extrair os valores de economia.'));
 const x=i=>64+i*600/Math.max(1,details.rounds.length-1), y=v=>145-120*v/max;
 const grid=[0,.25,.5,.75,1].map(p=>'<line x1="64" x2="664" y1="'+y(max*p)+'" y2="'+y(max*p)+'"/><text x="4" y="'+(y(max*p)+4)+'">'+money(max*p)+'</text>').join('');
 const series=groups.map((group,side)=>{
  let path='',previous=false;
  const dots=details.rounds.map((r,i)=>{
   const value=r.economy[side][0];
   if(value===null){previous=false;return ''}
   path+=(previous?'L':'M')+x(i)+' '+y(value)+' ';previous=true;
   return '<circle cx="'+x(i)+'" cy="'+y(value)+'" r="3" fill="'+sideColor[group.side]+'"><title>Round '+r.number+' · '+esc(group.label)+' · '+money(value)+'</title></circle>';
  }).join('');
  return '<path d="'+path+'" fill="none" stroke="'+sideColor[group.side]+'" stroke-width="2"/>'+dots;
 }).join('');
 return card('Saldo inicial por round','<svg class="analysis-economy-chart" viewBox="0 0 680 169" role="img" aria-label="Saldo inicial por round">'+grid+series+
  details.rounds.map((r,i)=>i%Math.max(1,Math.ceil(details.rounds.length/12))?'':'<text x="'+x(i)+'" y="164" text-anchor="middle">'+r.number+'</text>').join('')+'</svg>'+
  '<div class="analysis-team-key">'+groups.map(g=>'<span style="color:'+sideColor[g.side]+'">'+esc(g.label)+'</span>').join('')+'</div>')+
  card('Compras e equipamento','<div class="analysis-table-wrap"><table class="analysis-economy-table"><colgroup span="1"></colgroup><colgroup span="2"></colgroup><colgroup span="2"></colgroup>'+
   '<thead><tr><th rowspan="2" scope="col">Round</th>'+groups.map(g=>'<th colspan="2" scope="colgroup" class="economy-team economy-team-'+g.side+'">'+esc(g.label)+'</th>').join('')+
   '</tr><tr>'+groups.map(g=>'<th scope="col" class="economy-team-'+g.side+' economy-team-start">Gasto</th><th scope="col" class="economy-team-'+g.side+'">Equipamento</th>').join('')+
   '</tr></thead><tbody>'+details.rounds.map(r=>'<tr><th scope="row">'+r.number+'</th>'+r.economy.map((s,i)=>'<td class="economy-team-'+groups[i].side+' economy-team-start">'+money(s[1])+'</td><td class="economy-team-'+groups[i].side+'">'+money(s[2])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');
}

function demoOverview(demo,groups,matchCard){
 return matchCard({map:demo.map,won:demo.score?.[0],lost:demo.score?.[1],home:groups[0]?.label,away:groups[1]?.label,
  date:demo.rounds.length+' rounds · '+demo.players.length+' jogadores'})+
  '<div class="analysis-summary-teams">'+groups.map(group=>card(group.label,
   '<div class="analysis-team-key"><span>'+fmt(sum(group.players,'k'))+' abates</span><span>'+fmt(sum(group.players,'d'))+' mortes</span></div>')).join('')+'</div>';
}

function demoAvailable(record,groups){
 const demo=record.result;
 const available=['Visão Geral','Últimas Partidas'];
 const players=groups.flatMap(group=>group.players);
 const has=(...keys)=>players.some(p=>keys.some(key=>Number.isFinite(p[key])));
 if(players.length)available.push('Placar');
 if(record.capabilities?.economy)available.push('Economia');
 if(has('clutchWins','clutchAttempts'))available.push('Clutches');
 if(players.length>1)available.push('Confronto direto');
 if(players.some(player=>player.role&&player.role!=='—')||has('openingKills','trades','flashThrown'))available.push('Funções');
 if(record.capabilities?.map)available.push('Análise de mapa');
 if(has('flashThrown','flashAssists','flashed','enemyFlashes','utilityDamage'))available.push('Utilitários');
 if(demo.rounds.length>1)available.push('Evolução');
 if(demo.map)available.push('Mapas');
 if(groups.every(group=>group.players.length))available.push('Comparativo');
 return available;
}
function demoRoundTable(demo){
 return card('Resultados por round','<div class="analysis-table-wrap"><table><thead><tr><th>Round</th><th>Vencedor</th><th>Primeiro abate</th><th>Abates</th></tr></thead><tbody>'+
  demo.rounds.map(r=>'<tr><th>'+r.round+'</th><td>'+esc(r.winnerTeam?groupLabel(demo,r.winnerTeam):'—')+'</td><td>'+esc(r.opening||'—')+'</td><td>'+fmt(r.kills)+'</td></tr>').join('')+'</tbody></table></div>');
}
function demoComparison(groups){
 const keys=[['k','Abates'],['d','Mortes'],['a','Assistências'],['damage','Dano'],['trades','Trocas'],['openingKills','Aberturas']];
 return card('Comparativo das equipes','<div class="analysis-table-wrap"><table><thead><tr><th>Métrica</th>'+
  groups.map(g=>'<th>'+esc(g.label)+'</th>').join('')+'</tr></thead><tbody>'+
  keys.map(([key,label])=>'<tr><th>'+label+'</th>'+groups.map(g=>'<td>'+fmt(sum(g.players,key))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');
}

async function mapMarkup(demo,details){
 const map=/^de_[a-z0-9_]+$/.test(demo.map)?demo.map:null;
 if(!map)return card('Análise de mapa',note('Radar indisponível para este mapa.'));
 const response=await fetch('/demo/maps/'+map+'.txt');
 if(!response.ok)return card('Análise de mapa',note('Radar indisponível para este mapa.'));
 const calibration=await response.text();
 const read=key=>Number(calibration.match(new RegExp('"'+key+'"\\s+"(-?[0-9.]+)"','i'))?.[1]);
 const x=read('pos_x'),y=read('pos_y'),scale=read('scale');
 if(!scale||![x,y].every(Number.isFinite))return card('Análise de mapa',note('Calibração indisponível.'));
 const rounds=details.rounds.filter(r=>!mapRound||String(r.number)===mapRound);
 const points=mapType==='utility'?rounds.flatMap(r=>r.utility):rounds.flatMap(r=>r.kills.map(k=>({type:mapType,point:mapType==='kill'?k.origin:k.point})).filter(k=>k.point));
 const colors={flash:'#eac972',he:'#ef906b',smoke:'#82b6e5',fire:'#f38e5c',kill:'#89dca5'};
 return card('Posições registradas','<div class="analysis-map-controls"><div class="analysis-subtabs">'+
  [['kill','Abates'],['death','Mortes'],['utility','Granadas']].map(([key,label])=>'<button type="button" data-map-type="'+key+'" aria-pressed="'+(mapType===key)+'">'+label+'</button>').join('')+
  '<small>'+points.length+' posições</small></div><label>Round <select id="analysis-map-round"><option value="">Todos</option>'+
   details.rounds.map(r=>'<option '+(mapRound===String(r.number)?'selected ':'')+'value="'+r.number+'">'+r.number+'</option>').join('')+
  '</select></label></div>'+
  '<svg viewBox="0 0 1024 1024" class="analysis-map-plot" role="img" aria-label="Posições na demo"><image href="/demo/maps/'+map+'.png" width="1024" height="1024"/>'+
  points.map(({point,type})=>'<circle cx="'+(point[0]-x)/scale+'" cy="'+(y-point[1])/scale+'" r="6" fill="'+(colors[type]||'#ff8391')+'" opacity=".78"/>').join('')+'</svg>');
}

export function mount(root,context){
 const {tab,matches,source,profile}=context;
 let groups=externalGroups(matches,profile),catalog=[],demo=null,details=null,serial=0;
 const title=source==='demo'?'Demos locais':(profile||({faceit:'FACEIT',rushfy:'Rushfy',local:'Registros locais'}[source]));
 async function show(){
  const turn=++serial;
  let controls='<div class="analysis-heading"><h2>'+esc(tab)+'</h2><span>'+esc(title)+'</span>';
  if(source==='demo')controls+='<label>Demo<select id="analysis-demo">'+catalog.map(record=>'<option value="'+esc(record.id)+'" '+(chosenDemo===record.id?'selected':'')+'>'+esc(record.filename)+'</option>').join('')+'</select></label>';
  root.innerHTML=controls+'</div><div class="analysis-content">'+note('Carregando análise…')+'</div>';
  const content=root.querySelector('.analysis-content');
  if(!groups.some(g=>g.players.length)){
   content.innerHTML=note(source==='demo'?'Adicione uma demo na biblioteca Demo Test.':'Carregue partidas nesta fonte para examinar as estatísticas.');
   return;
  }
  try{
   if(demo&&['Economia','Confronto direto','Análise de mapa'].includes(tab)&&demo.replayReady)details=await demoDetails(demo.id,demo.result);
   if(turn!==serial||!root.isConnected)return;
   switch(tab){
   case 'Placar':content.innerHTML=scoreboard(groups);break;
   case 'Economia':content.innerHTML=details?economy(details,groups):note('A relação de compras por round está disponível para demos com replay preparado.');break;
   case 'Clutches':content.innerHTML=summaryTable('Clutches por jogador',groups,[stat('clutchAttempts','Tentativas'),stat('clutchWins','Vencidos'),column('conversion','Conversão',p=>pct(p.clutchWins,p.clutchAttempts),p=>fmt(pct(p.clutchWins,p.clutchAttempts),1,'%'))],'Esta fonte não informou tentativas de clutch.');break;
   case 'Confronto direto':{
    content.innerHTML=confrontation(groups,details)+(!demo?context.dashboardRadar(matches):'');
    const chooser=content.querySelector('#dashboard-radar-player');
    if(chooser)chooser.onchange=()=>{content.querySelector('#dashboard-radar-chart').innerHTML=context.dashboardRadarChart(matches,chooser.value)};
    break;
   }
   case 'Funções':{
    const assigned=groups.flatMap(g=>g.players.filter(p=>p.role).map(p=>'<tr><th scope="row">'+esc(p.name)+'</th><td>'+esc(p.role)+'</td></tr>'));
    content.innerHTML=card('Funções registradas',assigned.length?'<table><thead><tr><th>Jogador</th><th>Função</th></tr></thead><tbody>'+assigned.join('')+'</tbody></table>':note('Nenhuma função registrada para os jogadores deste recorte.'))+
     summaryTable('Participação por situação',groups,[stat('openingKills','Aberturas'),stat('trades','Trocas'),stat('flashThrown','Flashes')],'Esta fonte não informou eventos individuais por situação.');
    break;
   }
   case 'Análise de mapa':content.innerHTML=details?await mapMarkup(demo.result,details):matches.length?card('Mapas do recorte',context.pool(matches))+note('Posições no radar estão disponíveis para demos com replay preparado.'):note('Prepare o replay da demo para ver as posições.');break;
   case 'Utilitários':content.innerHTML=summaryTable('Utilitários por jogador',groups,scoreColumns.Utilitários,'Esta fonte não informou as métricas de utilitários.');break;
   case 'Visão Geral':content.innerHTML=demoOverview(demo.result,groups,context.matchOverviewCard);break;
   case 'Últimas Partidas':content.innerHTML=card(demo.filename,demoOverview(demo.result,groups,context.matchOverviewCard));break;
   case 'Evolução':content.innerHTML=demoRoundTable(demo.result);break;
   case 'Mapas':content.innerHTML=card('Mapa gravado',demoOverview(demo.result,groups,context.matchOverviewCard));break;
   case 'Comparativo':content.innerHTML=demoComparison(groups);break;
   default:content.innerHTML=demo?scoreboard(groups):note('Selecione uma categoria de análise.');
   }
  }catch(error){if(turn===serial&&root.isConnected)content.innerHTML=note(error.message)}
 }

 root.onclick=event=>{
  const {mode,sort,mapType:nextMap}=event.target.closest('button')?.dataset||{};
  if(mode){scoreMode=mode;sortKey='';void show()}
  if(sort){sortDirection=sortKey===sort?-sortDirection:-1;sortKey=sort;void show()}
  if(nextMap){mapType=nextMap;void show()}
 };
 root.onchange=event=>{
  if(event.target.id==='analysis-demo'){chosenDemo=event.target.value;loadDemo().catch(error=>{root.innerHTML=note(error.message)})}
  if(event.target.id==='analysis-map-round'){mapRound=event.target.value;void show()}
  if(event.target.dataset.compareIndex!==undefined){pair[Number(event.target.dataset.compareIndex)]=event.target.value;void show()}
 };
 async function loadDemo(){
  const turn=++serial;
  const id=chosenDemo;
  const record=await fetchJson('/__demo-library/'+id);
  if(turn!==serial||!root.isConnected)return;
  demo=record;details=null;groups=demoGroups(demo.result);
  if(!demo.result.rounds.some(r=>String(r.round)===mapRound))mapRound='';
  if(context.onAvailability(demoAvailable(record,groups))===false)return;
  void show();
 }
 if(source==='demo'){
  root.innerHTML=note('Carregando biblioteca de demos…');
  fetchJson('/__demo-library').then(records=>{
   if(!root.isConnected)return;
   catalog=records;
   chosenDemo=catalog.find(record=>record.id===chosenDemo)?.id||catalog[0]?.id||'';
   if(chosenDemo)return loadDemo();
   groups=[];
   if(context.onAvailability(['Visão Geral'])===false)return;
   return show();
  }).catch(error=>{if(root.isConnected)root.innerHTML=note(error.message)});
 }else void show();
}
import {demoFetch} from './demo/transport.js';

