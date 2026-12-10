import {parseEvents,parseHeader,parseTicks} from '@laihoe/demoparser2';
import {buildReplay} from './demo-replay.mjs';

const events=['begin_new_match','round_start','round_freeze_end','round_end','player_spawn','player_death','player_hurt','player_blind','flashbang_detonate','bomb_planted','bomb_defused'];
const side=value=>({T:2,CT:3,2:2,3:3})[value]??null;
const tickOrder=(a,b)=>a.tick-b.tick;

function analyze(rows,header,bytes){
 const players=new Map();
 const groups=new Map();
 for(const row of rows){
  const list=groups.get(row.event_name)||[];
  list.push(row);groups.set(row.event_name,list);
 }
 const list=name=>(groups.get(name)||[]).sort(tickOrder);
 const starts=list('round_freeze_end');
 const matchStart=list('begin_new_match').findLast(event=>event.tick<=starts.at(-1)?.tick)?.tick??0;
 const opens=starts.filter(event=>event.tick>=matchStart);
 const ends=list('round_end');
 const buys=list('round_start');
 const actions=rows.filter(row=>row.event_name.startsWith('player_')||['flashbang_detonate','bomb_planted','bomb_defused'].includes(row.event_name)).sort(tickOrder);
 const inferredFlashes=!groups.has('player_blind');
 const flashes=list('flashbang_detonate').filter(event=>event.tick>=matchStart);
 const wantedTicks=new Set(opens.map(event=>event.tick));
 if(inferredFlashes)for(const flash of flashes)for(const offset of [-1,0,1])wantedTicks.add(flash.tick+offset);
 const snapshots=new Map();
 for(const state of parseTicks(bytes,['team_num','team_clan_name','flash_duration','is_alive'],[...wantedTicks].sort((a,b)=>a-b))){
  if(!state.is_alive||!side(state.team_num))continue;
  const snapshot=snapshots.get(state.tick)||[];
  snapshot.push(state);snapshots.set(state.tick,snapshot);
 }
 const lastFlashByVictim=new Map();
 const teams={};
 const rounds=[];
 let actionIndex=0,endIndex=0,previousEnd=matchStart-1;

 function player(event,prefix){
  const name=event[prefix+'_name'];
  const team=side(event[prefix+'_team_num']);
  if(!name||!team)return null;
  const steam=event[prefix+'_steamid'];
  const id=steam&&String(steam)!=='0'?String(steam):'bot:'+name;
  if(!players.has(id))players.set(id,{id,name,team,k:0,d:0,a:0,hs:0,damage:0,flashed:0,enemyFlashes:0,flashThrown:0,
   flashAssists:0,openingKills:0,openingDeaths:0,trades:0,plants:0,defuses:0,clutchWins:0,clutchAttempts:0,
   rounds:0,kastRounds:0,survived:0,multikills:0,roundStats:[]});
  return players.get(id);
 }

 for(const [index,start] of opens.entries()){
  while(endIndex<ends.length&&ends[endIndex].tick<start.tick)endIndex++;
  const end=ends[endIndex];
  if(!end||end.tick>=(opens[index+1]?.tick??Infinity))continue;
  endIndex++;
  while(actions[actionIndex]?.tick<=previousEnd)actionIndex++;
  const participants=new Map(),kills=[];
  let opening=null;
  const alive=new Map(),clutches=new Map();
  function mark(event,prefix){
   const p=player(event,prefix);
   if(!p)return null;
   if(!participants.has(p.id))participants.set(p.id,{p,k:0,d:0,a:0,damage:0,traded:false,spawned:false});
   return participants.get(p.id);
  }
  for(const state of snapshots.get(start.tick)||[]){
   const entry=mark({user_name:state.name,user_steamid:state.steamid,user_team_num:state.team_num},'user');
   if(entry){
    const team=side(state.team_num);
    entry.spawned=true;alive.set(entry.p.id,team);
    const clan=state.team_clan_name?.trim();
    if(!rounds.length&&clan&&!teams[team])teams[team]=clan.replace(/^team_/i,'Equipe ');
   }
  }
  const spawnCount=alive.size;
  const baselineSides=new Set();
  for(const [id,team] of alive)if(players.get(id).team===2)baselineSides.add(team);
  while(actionIndex<actions.length&&actions[actionIndex].tick<=end.tick){
   const e=actions[actionIndex++];
   if(e.tick<start.tick&&e.event_name!=='player_spawn')continue;
   const victim=mark(e,'user');
   const attacker=mark(e,'attacker');
   const enemy=Boolean(victim&&attacker&&victim!==attacker&&side(e.user_team_num)!==side(e.attacker_team_num));
   switch(e.event_name){
    case 'player_spawn':
     if(victim)victim.spawned=true;
     break;
    case 'player_death': {
     if(victim){
      victim.d++;victim.p.d++;alive.delete(victim.p.id);
      if(spawnCount>=4){
       const t=[...alive].filter(([,team])=>team===2),ct=[...alive].filter(([,team])=>team===3);
       for(const [remaining,opponents,team] of [[t,ct,2],[ct,t,3]]){
        if(remaining.length===1&&opponents.length>0&&!clutches.has(team))clutches.set(team,remaining[0][0]);
       }
      }
     }
     if(!enemy)break;
     attacker.k++;attacker.p.k++;
     if(e.headshot===true||e.headshot===1)attacker.p.hs++;
     const assist=mark(e,'assister');
     if(assist&&assist!==attacker&&assist!==victim&&side(e.assister_team_num)===side(e.attacker_team_num)){
      assist.a++;assist.p.a++;
      if(e.assistedflash)assist.p.flashAssists++;
     }
     if(!opening){opening=attacker.p.name;attacker.p.openingKills++;victim.p.openingDeaths++}
     const traded=kills.filter(kill=>e.tick-kill.tick<=320&&kill.attacker===victim&&kill.team===side(e.attacker_team_num)&&!kill.victim.traded);
     if(traded.length){attacker.p.trades++;for(const kill of traded)kill.victim.traded=true}
     kills.push({tick:e.tick,attacker,victim,team:side(e.user_team_num)});
     break;
    }
    case 'player_hurt':
     if(enemy){
      const damage=Math.max(0,Number(e.dmg_health)||0);
      attacker.damage+=damage;attacker.p.damage+=damage;
     }
     break;
    case 'player_blind':
     if(victim)victim.p.flashed++;
     if(enemy)attacker.p.enemyFlashes++;
     break;
    case 'flashbang_detonate':
     if(victim){
      victim.p.flashThrown++;
      if(inferredFlashes){
       const before=new Map((snapshots.get(e.tick-1)||[]).map(state=>[String(state.steamid),state.flash_duration]));
       const affected=new Set();
       for(const offset of [0,1])for(const state of snapshots.get(e.tick+offset)||[]){
        const target=mark({user_name:state.name,user_steamid:state.steamid,user_team_num:state.team_num},'user');
        if(!target||affected.has(target.p.id)||e.tick-(lastFlashByVictim.get(target.p.id)??-Infinity)<=1)continue;
        if(Number(state.flash_duration)-(before.get(String(state.steamid))??0)<=0.01)continue;
        affected.add(target.p.id);lastFlashByVictim.set(target.p.id,e.tick);target.p.flashed++;
        if(side(state.team_num)!==side(e.user_team_num)&&!flashes.some(other=>other!==e&&Math.abs(other.tick-e.tick)<=1))victim.p.enemyFlashes++;
       }
      }
     }
     break;
    case 'bomb_planted':
     if(victim)victim.p.plants++;
     break;
    case 'bomb_defused':
     if(victim)victim.p.defuses++;
     break;
   }
  }
  const buy=buys.findLast(event=>event.tick>previousEnd&&event.tick>=matchStart&&event.tick<=start.tick);
  const replayStart=buy?.tick??Math.max(previousEnd+1,matchStart,start.tick-64*20);
  previousEnd=end.tick;
  const round=rounds.length+1;
  const winner=side(end.winner),startT=[...baselineSides];
  const winnerTeam=winner&&startT.length===1?(winner===startT[0]?2:3):null;
  rounds.push({round,winner,winnerTeam,opening,kills:kills.length,spawnCount,replayStart,replayLive:start.tick,replayEnd:end.tick});
  for(const [team,id] of clutches){
   players.get(id).clutchAttempts++;
   if(winner===team&&alive.has(id))players.get(id).clutchWins++;
  }
  for(const stats of participants.values()){
   const {p,k,d,a,damage,traded,spawned}=stats;
   p.rounds++;
   if(spawned&&!d)p.survived++;
   if(k>=2)p.multikills++;
   if(k||a||traded||(spawned&&!d))p.kastRounds++;
   p.roundStats.push({round,k,d,a,damage});
  }
 }
 if(!rounds.length||!players.size)throw Error('A demo não contém rounds completos com jogadores. Use a gravação de uma partida de CS2.');
 const rosterComplete=rounds.every(round=>round.spawnCount>=2);
 return {
  map:header.map_name||header.mapName||'Mapa desconhecido',rounds,rosterComplete,teams,
  flashAvailable:groups.has('player_blind')||flashes.length>0,inferredFlashes,
  score:rounds.every(r=>r.winnerTeam)?[2,3].map(team=>rounds.filter(r=>r.winnerTeam===team).length):null,
  players:[...players.values()].map(p=>({...p,
   kdr:p.d?p.k/p.d:null,adr:rosterComplete?p.damage/p.rounds:null,
   hsPercent:p.k?100*p.hs/p.k:null,kast:rosterComplete?100*p.kastRounds/p.rounds:null
  })).sort((a,b)=>b.k-a.k||a.d-b.d||a.name.localeCompare(b.name))
 };
}

self.onmessage=({data})=>{
 try{
  const bytes=Buffer.from(data);
  if(bytes.toString('ascii',0,7)!=='PBDEMS2')throw Error('Arquivo inválido. Se a demo estiver compactada, extraia o .dem antes de selecionar.');
  const header=parseHeader(bytes);
  const rows=parseEvents(bytes,events,['team_num'],[]);
  const result=analyze(rows,header,bytes);
  let replay=[],replayError;
  try{replay=buildReplay(bytes,result.rounds)}catch(error){
   replayError='O replay não pôde ser extraído desta gravação.';
   console.error('Replay:',error?.message||error);
  }
  self.postMessage({result,replay,replayError});
 }catch(error){
  self.postMessage({error:'Não foi possível ler a demo. '+(error?.message||String(error))});
 }
};
