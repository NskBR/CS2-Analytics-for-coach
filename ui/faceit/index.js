
(() => {
 const root=()=>document.querySelector('#dialog[open] #faceit-workspace')||document.querySelector('#screen #faceit-workspace');
 const escape=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
 const invoke=(command,args)=>window.__TAURI__?.core?.invoke(command,args)??Promise.reject('Abra o aplicativo desktop para consultar a FACEIT.');
 const attributes=[['Matches','Partidas'],['Wins','Vitórias'],['Win Rate %','Taxa de vitória','%'],['Average K/D Ratio','K/D médio'],['Average ADR','ADR médio'],['Average Headshots %','Headshots','%']];
 let kind='player',query='',hasKey=false,keyForm=false,result=null,previous=[],message='',busy=false,revision=0;
 const blank=label=>'<p class="faceit-empty">'+escape(label)+'</p>';
 const format=(value,suffix='')=>{
  if(value==null||value==='')return '—';
  const number=Number(String(value).replace('%',''));
  return Number.isFinite(number)?number.toLocaleString('pt-BR',{maximumFractionDigits:2})+suffix:escape(value);
 };
 const list=items=>Array.isArray(items)?items:[];

 function numberField(value){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  if(typeof value==='string'&&!value.trim())return null;
  const number=Number(String(value).trim().replace(/%$/,''));
  return Number.isFinite(number)&&number>=0?number:null;
 }
 function readMetric(stats,...keys){
  for(const key of keys){
   const value=numberField(stats?.[key]);
   if(value!=null)return value;
  }
  return null;
 }
 function normalizePlayer(player){
  const raw=player.player_stats??{},name=player.nickname;
  if(typeof name!=='string'||!name.trim())return null;
  const k=readMetric(raw,'Kills'),d=readMetric(raw,'Deaths');
  if(k==null||d==null)return null;

  const pair=(attemptKey,winKey)=>{
   const attempts=readMetric(raw,attemptKey),wins=readMetric(raw,winKey);
   return attempts!=null&&wins!=null&&wins<=attempts?{attempts,wins}:null;
  };
  const opening=pair('Entry Count','Entry Wins');
  const clutches=[pair('1v1Count','1v1Wins'),pair('1v2Count','1v2Wins')].filter(Boolean);
  const utilities=pair('Flash Count','Flash Successes');
  const kast=readMetric(raw,'KAST %','KAST','KAST%');
  return {name,role:'—',k,d,assists:readMetric(raw,'Assists'),headshots:readMetric(raw,'Headshots'),
   damage:readMetric(raw,'Damage'),adr:readMetric(raw,'ADR','Average Damage per Round'),
   kastPercent:kast!=null&&kast<=100?kast:null,rating:readMetric(raw,'FACEIT Rating','Rating'),
   impact:readMetric(raw,'Impact Rating','Impact'),
   openingAttempts:opening?.attempts??null,openingWins:opening?.wins??null,
   clutchAttempts:clutches.length?clutches.reduce((n,item)=>n+item.attempts,0):null,
   clutchWins:clutches.length?clutches.reduce((n,item)=>n+item.wins,0):null,
   flashes:utilities?.attempts??null,flashSuccesses:utilities?.wins??null,
   utilityDamage:readMetric(raw,'Utility Damage')};
 }
 function normalizeFaceitImport(payload){
  const maps=new Map();
  let skipped=Number(payload.warnings)||0;
  for(const entry of list(payload.matches)){
   const history=entry.match,finished=Number(history?.finished_at);
   if(!Number.isFinite(finished)||finished<=0||!history?.match_id){skipped++;continue}
   const date=new Date(finished*(finished<1e12?1000:1));
   if(!Number.isFinite(date.getTime())){skipped++;continue}
   const historyTeams=Object.values(history.teams??{});
   for(const [index,round] of list(entry.rounds).entries()){
    const sides=list(round.teams);
    const verifiedTeam=historyTeams.find(team=>team.team_id===payload.id);
    const verifiedPlayers=new Set(list(verifiedTeam?.players).map(player=>player.player_id).filter(Boolean));
    const verifiedSides=verifiedPlayers.size?sides.filter(candidate=>list(candidate.players).some(player=>verifiedPlayers.has(player.player_id))):[];
    const side=payload.kind==='player'
     ?sides.find(item=>list(item.players).some(player=>player.player_id===payload.id))
     :sides.find(item=>item.team_id===payload.id)??(verifiedSides.length===1?verifiedSides[0]:null);
    const rival=sides.find(item=>item!==side);
    const map=round.round_stats?.Map;
    if(!side||!rival||typeof map!=='string'||!map){skipped++;continue}
    const own=readMetric(side.team_stats,'Final Score'),other=readMetric(rival.team_stats,'Final Score');
    const score=String(round.round_stats?.Score??'').match(/^\s*(\d+)\s*[-:/]\s*(\d+)\s*$/);
    const outcome=numberField(side.team_stats?.['Team Win']);
    const winner=round.round_stats?.Winner;
    const identifiable=typeof winner==='string'&&[side.team_id,rival.team_id].includes(winner);
    const win=outcome===1||outcome==null&&identifiable&&winner===side.team_id;
    const lose=outcome===0||outcome==null&&identifiable&&winner===rival.team_id;
    const canInfer=score&&(win||lose);
    const high=score?Math.max(+score[1],+score[2]):null,low=score?Math.min(+score[1],+score[2]):null;
    const won=own??(canInfer?(win?high:low):null);
    const lost=other??(canInfer?(win?low:high):null);
    if(!Number.isInteger(won)||!Number.isInteger(lost)||won+lost===0){skipped++;continue}
    const selected=list(side.players).filter(player=>payload.kind==='team'||player.player_id===payload.id);
    const stats=selected.map(normalizePlayer).filter(Boolean);
    if(!stats.length){skipped++;continue}
    const opponent=historyTeams.find(item=>item.team_id===rival.team_id)?.nickname
     ||rival.team_stats?.['Team Name']||'Adversário não informado';
    const mapId=round.match_round??index+1;
    const id='faceit:'+history.match_id+':'+mapId+':'+map;
    maps.set(id,{id,date:date.toISOString().slice(0,10),opponent,league:history.competition_name||'FACEIT',
     kind:history.competition_type==='matchmaking'?'Matchmaking':'FACEIT',map,won,lost,stats});
   }
  }
  return {version:2,kind:payload.kind,name:payload.name,matches:[...maps.values()].sort((a,b)=>a.date.localeCompare(b.date)),skipped};
 }
 async function importSelected(){
  if(busy||!result||result.type!=='detail')return;
  const id=result.kind==='player'?result.profile.player_id:result.profile.team_id;
  if(!id)return;
  const enrollment=Boolean(root()?.closest('.player-enrollment'));
  if(enrollment&&result.kind!=='player')return;
  const current=++revision;
  busy=true;message='Importando partidas e mapas da FACEIT…';redraw();
  try{
   const payload=await invoke('faceit_import',{kind:result.kind,id});
   if(current!==revision)return;
   const imported=normalizeFaceitImport(payload);
   if(!imported.matches.length){message='Nenhum mapa retornou placar e estatísticas utilizáveis para esta seleção.';return}
   message='';
   window.dispatchEvent(new CustomEvent('cs2-faceit-imported',{detail:{...imported,enrollment,profileId:id}}));
  }catch(error){if(current===revision)message=typeof error==='string'?error:'Não foi possível importar as partidas.'}
  finally{if(current===revision){busy=false;redraw()}}
 }

 const rowButton=(type,id,label,detail)=>id
   ? '<button type="button" class="faceit-row" data-faceit-kind="'+type+'" data-faceit-id="'+escape(id)+'"><span><strong>'+escape(label)+'</strong>'+(detail?'<small>'+escape(detail)+'</small>':'')+'</span><span aria-hidden="true" class="faceit-row-arrow"></span></button>'
   : '<div class="faceit-row"><span><strong>'+escape(label)+'</strong></span></div>';
 function metricStrip(data){
  const valid=data.filter(([,value])=>value!=null&&value!=='');
  return valid.length?'<dl class="faceit-metrics">'+valid.map(([label,value,suffix])=>'<div><dt>'+escape(label)+'</dt><dd>'+format(value,suffix)+'</dd></div>').join('')+'</dl>':'';
 }
 function renderResult(){
  if(busy)return '<p class="faceit-empty" role="status">Consultando a FACEIT…</p>';
  if(!result)return blank(hasKey?'Pesquise um jogador ou time para abrir o perfil.':'Adicione uma chave da Data API para consultar perfis reais.');
  if(result.type==='results'){
   const items=list(result.items),player=result.kind==='player';
   return items.length?'<section aria-label="Resultados da busca"><h2>Resultados <small>'+items.length+'</small></h2><div class="faceit-list">'+items.map(item=>rowButton(result.kind,player?item.player_id:item.team_id,player?item.nickname:item.name||item.nickname,player?item.country?.toUpperCase():item.game?.toUpperCase())).join('')+'</div></section>':blank('Nenhum resultado de CS2 para esse nome.');
  }
  const profile=result.profile??{},raw=result.stats?.lifetime??{};
  const player=result.kind==='player',game=profile.games?.cs2??{};
  const title=player?profile.nickname:profile.name||profile.nickname;
  const meta=player?[profile.country?.toUpperCase(),game.region].filter(Boolean).join(' · '):profile.game?.toUpperCase();
  const metrics=[...(player?[['Elo',game.faceit_elo],['Nível',game.skill_level]]:[]),...attributes.map(([key,label,suffix])=>[label,raw[key],suffix])];
  const cards=metricStrip(metrics);
  let details;
  if(player){
   const teams=list(result.teams?.items),recent=list(result.recent?.items);
   const rows=recent.map(item=>{
    const s=item.stats??{};
    return '<tr><td>'+escape(s.Map||'—')+'</td><td>'+format(s.Kills)+'</td><td>'+format(s.Deaths)+'</td><td>'+format(s['K/D Ratio'])+'</td><td>'+format(s.ADR)+'</td></tr>';
   }).join('');
   const teamsContent=teams.length?'<div class="faceit-list">'+teams.map(item=>rowButton('team',item.team_id,item.name||item.nickname,item.game?.toUpperCase())).join('')+'</div>':blank(result.teams?'A FACEIT não retornou times associados a este perfil.':'Os times associados estão indisponíveis nesta consulta.');
   details='<div class="faceit-detail-grid"><section class="faceit-section"><h2>Partidas recentes</h2>'+(recent.length?'<div class="scroll"><table><thead><tr><th>Mapa</th><th>Abates</th><th>Mortes</th><th>K/D</th><th>ADR</th></tr></thead><tbody>'+rows+'</tbody></table></div>':blank('Estatísticas recentes indisponíveis.'))+'</section><section class="faceit-section"><h2>Times associados</h2>'+teamsContent+'</section></div>';
  }else{
   const members=list(profile.members);
   details='<section class="faceit-section"><h2>Elenco</h2>'+(members.length?'<div class="faceit-list">'+members.map(item=>rowButton('player',item.user_id||item.player_id,item.nickname,item.country?.toUpperCase())).join('')+'</div>':blank('A FACEIT não retornou o elenco deste time.'))+'</section>';
  }
  return '<div class="faceit-profile-head">'+(previous.length?'<button type="button" data-faceit-back>Voltar</button>':'')+'<div><h2>'+escape(title||'Perfil FACEIT')+'</h2><small>'+escape(meta||'')+'</small></div><button type="button" class="primary faceit-import-button" data-faceit-import>Importar dados da FACEIT</button></div>'+cards+(!result.stats?blank('Estatísticas agregadas de CS2 indisponíveis nesta consulta.'):'')+details;
 }
 function render(){
  return '<section id="faceit-workspace" class="faceit-workspace"><div class="faceit-search-head"><form id="faceit-search" class="faceit-search"><div class="faceit-kind" role="group" aria-label="Buscar por nome"><button type="button" data-faceit-mode="player" aria-pressed="'+(kind==='player')+'">Jogadores</button><button type="button" data-faceit-mode="team" aria-pressed="'+(kind==='team')+'">Times</button></div><div class="faceit-search-field"><input id="faceit-query" name="query" type="search" aria-label="Nome ou link da FACEIT" placeholder="Nome ou link da FACEIT" maxlength="450" value="'+escape(query)+'" required><button class="primary" '+(busy?'disabled':'')+'>Pesquisar</button></div></form><button type="button" data-faceit-config aria-expanded="'+keyForm+'">Chave da API</button></div>'+(keyForm?'<form id="faceit-key-form" class="faceit-key-form"><label for="faceit-key">Chave da FACEIT Data API</label><div><input type="password" id="faceit-key" name="key" autocomplete="off" maxlength="512" required><button class="primary">Usar nesta sessão</button>'+(hasKey?'<button type="button" data-faceit-forget>Remover</button>':'')+'</div><small>A chave fica na memória do aplicativo até fechar a janela.</small></form>':'')+'<p class="faceit-message" role="status">'+escape(message)+'</p><div class="faceit-content" aria-busy="'+busy+'">'+renderResult()+'</div></section>';
 }
 function redraw(focus){
  const element=root();
  if(!element)return;
  element.outerHTML=render();
  if(focus)document.querySelector(focus)?.focus({preventScroll:true});
 }
 async function ready(){
  try{
   const configured=await invoke('faceit_key_status');
   if(configured!==hasKey){hasKey=configured;redraw()}
  }catch{}
 }
 async function run(command,args){
  const current=++revision;busy=true;message='';redraw();
  try{const response=await invoke(command,args);if(current===revision)result=response}
  catch(error){if(current===revision)message=typeof error==='string'?error:'Não foi possível consultar a FACEIT.'}
  finally{if(current===revision){busy=false;redraw()}}
 }
 document.addEventListener('input',event=>{if(event.target.id==='faceit-query')query=event.target.value});
 document.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.id==='faceit-search'){
   event.preventDefault();if(busy)return;
   query=new FormData(form).get('query').trim();if(!query)return;
   if(window.__TAURI__&&!hasKey){keyForm=true;message='Adicione uma chave antes de pesquisar.';redraw('#faceit-key');return}
   if(root()?.closest('.player-enrollment')&&!/^(?:https?:\/\/)?(?:www\.)?faceit\.com\/(?:[a-z-]+\/)?players\/[^/?#]+/i.test(query)){
    message='Cole o link do perfil de um jogador FACEIT.';redraw('#faceit-query');return;
   }
   result=null;previous=[];void run('faceit_search',{query,kind});
  }else if(form.id==='faceit-key-form'){
   event.preventDefault();
   const keyInput=form.elements.key,key=keyInput.value;
   try{await invoke('faceit_set_key',{key});hasKey=true;keyForm=false;message='Chave configurada para esta sessão.';redraw('#faceit-query')}
   catch(error){message=typeof error==='string'?error:'Não foi possível configurar a chave.';redraw('#faceit-key')}
  }
 });
 document.addEventListener('click',async event=>{
  const button=event.target.closest('#faceit-workspace button');
  if(!button)return;
  const d=button.dataset;
  if(button.hasAttribute('data-faceit-import')){void importSelected();return}
  if(d.faceitMode&&!root()?.closest('.player-enrollment')){kind=d.faceitMode;redraw('[data-faceit-mode="'+kind+'"]')}
  if(button.hasAttribute('data-faceit-config')){keyForm=!keyForm;redraw(keyForm?'#faceit-key':'[data-faceit-config]')}
  if(button.hasAttribute('data-faceit-forget')){
   try{await invoke('faceit_set_key',{key:null});revision++;hasKey=false;busy=false;result=null;previous=[];message='Chave removida.';redraw('#faceit-key')}
   catch{message='Não foi possível remover a chave.';redraw()}
  }
  if(d.faceitId&&!busy){previous.push(result);void run('faceit_detail',{kind:d.faceitKind,id:d.faceitId})}
  if(button.hasAttribute('data-faceit-back')&&previous.length){result=previous.pop();message='';redraw()}
 });
 function startPlayer(){revision++;kind='player';query='';result=null;previous=[];busy=false;message=''}
 window.cs2Faceit={render,ready,startPlayer};
})();




