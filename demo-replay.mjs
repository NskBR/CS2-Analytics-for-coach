import {parseEvents,parseGrenades,parseTicks} from '@laihoe/demoparser2';

const TICK_RATE=64;
const STEP=8;
const stateFields=['X','Y','Z','yaw','team_num','is_alive','health','armor_value','balance','active_weapon_name','inventory','has_helmet','has_defuser','flash_duration',
 'start_balance','cash_spent_this_round','current_equip_value','round_start_equip_value'];
const replayEvents=['weapon_fire','bullet_impact','player_death','smokegrenade_detonate','smokegrenade_expired',
 'flashbang_detonate','hegrenade_detonate','inferno_startburn','decoy_started','grenade_thrown','bomb_planted','bomb_defused','bomb_exploded'];
const key=(steamid,name)=>steamid&&String(steamid)!=='0'?String(steamid):name?'bot:'+name:null;
const coordinates=row=>[row.x,row.y,row.z].every(Number.isFinite)?[row.x,row.y,row.z]:null;
const isGun=weapon=>weapon&&!/knife|bayonet|grenade|molotov|inferno|decoy|flashbang|c4|breachcharge/i.test(weapon);
const roundNumber=value=>Math.round(value*10)/10;
const detonations={smokegrenade_detonate:'smoke',flashbang_detonate:'flash',hegrenade_detonate:'he',inferno_startburn:'fire',decoy_started:'decoy'};
function grenadeKind(value){
 if(/molotov|incgrenade/i.test(value))return 'fire';
 if(/smoke/i.test(value))return 'smoke';
 if(/flash/i.test(value))return 'flash';
 if(/hegrenade/i.test(value))return 'he';
 if(/decoy/i.test(value))return 'decoy';
 return null;
}

function grenadeFlights(bytes,events,rounds){
 const queues=new Map(),byEntity=new Map(),fireByOwner=new Map(),flights=[];
 let index=0;
 for(const event of events){
  while(index<rounds.length&&event.tick>rounds[index].replayEnd)index++;
  if(index===rounds.length)break;
  const round=rounds[index];
  if(event.tick<round.replayStart)continue;
  const owner=key(event.user_steamid,event.user_name);
  if(event.event_name==='grenade_thrown'){
   const type=grenadeKind(event.weapon);
   if(!type||!owner)continue;
   const id=owner+':'+type,queue=queues.get(id)||[];
   queue.push(event.tick);queues.set(id,queue);
  }
  const type=detonations[event.event_name],point=coordinates(event);
  if(!type||!point)continue;
  const queue=queues.get(owner+':'+type);
  while(queue?.length&&queue[0]<Math.max(round.replayStart,event.tick-8*TICK_RATE))queue.shift();
  if(type==='fire'&&!queue?.length)continue;
  const start=queue?.shift()??Math.max(round.replayStart,event.tick-6*TICK_RATE);
  const flight={type,start,end:event.tick,point,round,tracks:new Map(),owner};
  flights.push(flight);
  const registry=type==='fire'?fireByOwner:byEntity;
  const id=type==='fire'?owner:event.entityid;
  const list=registry.get(id)||[];
  list.push(flight);registry.set(id,list);
 }
 if(!flights.length)return new Map();
 for(const sample of parseGrenades(bytes,[],true)){
  const type=grenadeKind(sample.grenade_type);
  if(!type||!String(sample.grenade_type).includes('Projectile')||!coordinates(sample))continue;
  const owner=key(sample.steamid,sample.name);
  const candidates=type==='fire'?fireByOwner.get(owner):byEntity.get(sample.grenade_entity_id);
  if(!candidates)continue;
  const flight=candidates.find(f=>f.type===type&&sample.tick>=f.start&&sample.tick<=f.end&&(!f.owner||!owner||f.owner===owner));
  if(!flight)continue;
  let track=flight.tracks.get(sample.grenade_entity_id);
  if(!track){track={samples:[],last:null};flight.tracks.set(sample.grenade_entity_id,track)}
  const point=[sample.tick-flight.round.replayStart,roundNumber(sample.x),roundNumber(sample.y),roundNumber(sample.z)];
  if(!track.last||point[0]-track.samples.at(-1)[0]>=3)track.samples.push(point);
  track.last=point;
 }
 const grouped=new Map();
 for(const flight of flights){
  const distance=track=>Math.hypot(track.last[1]-flight.point[0],track.last[2]-flight.point[1],track.last[3]-flight.point[2]);
  const track=[...flight.tracks.values()].filter(track=>track.samples.length>=2).sort((a,b)=>distance(a)-distance(b))[0];
  if(!track||distance(track)>240)continue;
  const points=track.samples;
  if(points.at(-1)[0]!==track.last[0])points.push(track.last);
  const end=flight.end-flight.round.replayStart;
  const landing=[end,...flight.point.map(roundNumber)];
  if(points.at(-1)[0]===end)points[points.length-1]=landing;else points.push(landing);
  const list=grouped.get(flight.round.round)||[];
  list.push({type:flight.type,end,points});grouped.set(flight.round.round,list);
 }
 return grouped;
}

export function buildReplay(bytes,rounds){
 const events=parseEvents(bytes,replayEvents,[],[]).sort((a,b)=>a.tick-b.tick);
 const wanted=new Set();
 for(const round of rounds){
  for(let tick=round.replayStart;tick<=round.replayEnd;tick+=STEP)wanted.add(tick);
  wanted.add(round.replayLive);
  wanted.add(round.replayEnd);
 }
 let roundIndex=0;
 const perRound=rounds.map(()=>[]);
 for(const event of events){
  while(roundIndex<rounds.length&&event.tick>rounds[roundIndex].replayEnd)roundIndex++;
  if(roundIndex===rounds.length)break;
  if(event.tick<rounds[roundIndex].replayStart)continue;
  perRound[roundIndex].push(event);
  if(event.event_name==='player_death'||event.event_name==='bomb_planted')wanted.add(event.tick);
 }
 const ticks=parseTicks(bytes,stateFields,[...wanted].sort((a,b)=>a-b));
 const snapshots=new Map();
 for(const p of ticks){
  const id=key(p.steamid,p.name);
  if(!id||![2,3].includes(p.team_num)||![p.X,p.Y,p.Z].every(Number.isFinite))continue;
  const snapshot=snapshots.get(p.tick)||new Map();
  snapshot.set(id,[id,p.name,p.team_num,roundNumber(p.X),roundNumber(p.Y),roundNumber(p.Z),
   roundNumber(p.yaw??0),Boolean(p.is_alive),p.health??null,p.armor_value??null,p.balance??null,
   p.active_weapon_name||'',p.inventory||[],Boolean(p.has_helmet),Boolean(p.has_defuser),p.flash_duration||0,
   p.start_balance??null,p.cash_spent_this_round??null,p.current_equip_value??null,p.round_start_equip_value??null]);
  snapshots.set(p.tick,snapshot);
 }
 const ordered=[...snapshots].sort((a,b)=>a[0]-b[0]);
 let flights;
 try{flights=grenadeFlights(bytes,events,rounds)}catch(error){console.error('Trajetórias de granadas:',error);flights=new Map()}
 let cursor=0;
 return rounds.map((round,i)=>{
  const start=round.replayStart,end=round.replayEnd,frames=[];
  while(cursor<ordered.length&&ordered[cursor][0]<start)cursor++;
  while(cursor<ordered.length&&ordered[cursor][0]<=end){
   const [tick,players]=ordered[cursor++];
   frames.push([tick-start,[...players.values()]]);
  }
  const marks=[],smokes=[],activeSmokes=new Map();
  for(const e of perRound[i]){
   const t=e.tick-start,id=key(e.user_steamid,e.user_name),point=coordinates(e);
   if(e.event_name==='weapon_fire'&&id&&isGun(e.weapon))marks.push({t,type:'shot',id});
   if(e.event_name==='bullet_impact'&&point&&id)marks.push({t,type:'impact',id,point});
   if(e.event_name==='player_death'&&id)marks.push({t,type:'death',id,attackerId:key(e.attacker_steamid,e.attacker_name),attacker:e.attacker_name,victim:e.user_name,weapon:e.weapon,headshot:e.headshot});
   if(e.event_name==='smokegrenade_detonate'&&point){
    const smoke={t,until:Math.min(end-start,t+22*TICK_RATE),point,estimated:true};
    smokes.push(smoke);
    if(e.entityid!=null)activeSmokes.set(e.entityid,smoke);
   }
   if(e.event_name==='smokegrenade_expired'){
    const smoke=activeSmokes.get(e.entityid);
    if(smoke){smoke.until=t;smoke.estimated=false;activeSmokes.delete(e.entityid)}
   }
   const blast={flashbang_detonate:'flash',hegrenade_detonate:'he',inferno_startburn:'fire'}[e.event_name];
   if(blast&&point)marks.push({t,type:blast,point});
   if(e.event_name==='bomb_planted')marks.push({t,type:'plant',id});
   if(e.event_name==='bomb_defused'||e.event_name==='bomb_exploded')marks.push({t,type:e.event_name==='bomb_defused'?'defuse':'explode'});
  }
  return {number:round.round,duration:end-start,liveAt:round.replayLive-start,tickRate:TICK_RATE,frames,marks,smokes,flights:flights.get(round.round)||[]};
 });
}
