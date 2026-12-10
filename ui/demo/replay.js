const colors={2:'#f1a15f',3:'#7abbff'};
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const time=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds)%60).padStart(2,'0');
const symbols={
 previous:'<path d="M5 5v14m13-13-9 6 9 6z"/>',next:'<path d="M19 5v14M6 6l9 6-9 6z"/>',
 back:'<path d="M5 8a8 8 0 1 1-1 8M4 4v5h5"/>',forward:'<path d="M19 8a8 8 0 1 0 1 8m0-12v5h-5"/>',
 play:'<path d="M9 5l11 7-11 7z" fill="currentColor" stroke="none"/>',pause:'<path d="M9 6v12m6-12v12" stroke-width="3"/>',
 aim:'<circle cx="12" cy="12" r="6"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1"/>',
 skull:'<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M12 2a9 9 0 0 0-5 16.5V22h3v-3h1v3h2v-3h1v3h3v-3.5A9 9 0 0 0 12 2Zm-4 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-4 3-1.5 3h3L12 14Z"/>',
 death:'<path d="m6 6 12 12m0-12L6 18" stroke-width="3"/>',
 objective:'<path d="m12 4 8 8-8 8-8-8z"/>'
};
const glyph=name=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+symbols[name]+'</svg>';
const transport=(action,label,shape,suffix='')=>'<button type="button" data-action="'+action+'" aria-label="'+label+'" title="'+label+'">'+glyph(shape)+suffix+'</button>';
const equipmentRoot='/demo/equipment/';
const weaponAliases={bayonet:'knife_bayonet',firebomb:'molotov',world:'worldspawn',planted_c4:'c4',bomb:'c4'};
const displayWeaponAliases={
 glock18:'glock',usps:'usp_silencer',dualberettas:'elite',m4a1s:'m4a1_silencer',m4a4:'m4a1',r8revolver:'revolver',
 deserteagle:'deagle',cz75auto:'cz75a',ppbizon:'bizon',galilar:'galilar',zeusx27:'taser',sg553:'sg556',
 incgrenade:'incgrenade',incendiarygrenade:'incgrenade',decoygrenade:'decoy',hegrenade:'hegrenade',
 highexplosivegrenade:'hegrenade',m9bayonet:'knife_m9_bayonet',classicknife:'knife_css',talonknife:'knife_widowmaker',
 paracordknife:'knife_cord',survivalknife:'knife_canis',huntsmanknife:'knife_tactical',nomadknife:'knife_outdoor',
 navajaknife:'knife_gypsy_jackknife',shadowdaggers:'knife_push',c4explosive:'c4',kevlarvest:'kevlar',
 kevlarhelmet:'armor_helmet',defusekit:'defuser'
};
const currency=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
const money=value=>Number.isFinite(value)?'$'+currency.format(value):'—';
const pistolIcons=new Set(['glock','usp_silencer','usp_silencer_off','hkp2000','p2000','p250','elite','fiveseven','tec9','cz75a','deagle','revolver']);
const primaryIcons=new Set(['ak47','m4a1','m4a1_silencer','m4a1_silencer_off','awp','ssg08','scar20','g3sg1','aug','sg556',
 'famas','galilar','mac10','mp5sd','mp7','mp9','ump45','p90','bizon','nova','xm1014','mag7','sawedoff','m249','negev']);
const sumMoney=(players,index)=>players.length&&players.every(p=>Number.isFinite(p[index]))?
 players.reduce((sum,p)=>sum+p[index],0):null;
const utilityColors={smoke:'#bdccdc',flash:'#e8f7ff',he:'#ffab72',fire:'#ff8056',decoy:'#e8d1a5'};
let equipmentList;
function availableEquipment(){
 return equipmentList??=fetch(equipmentRoot+'icons.json').then(async response=>{
  if(!response.ok)throw Error('Ícones indisponíveis');
  return new Set(await response.json());
 }).catch(()=>{equipmentList=undefined;return new Set()});
}
const image=url=>new Promise(resolve=>{
 const img=new Image();
 img.onload=()=>resolve(img);
 img.onerror=()=>resolve(null);
 img.src=url;
});

async function overview(map){
 if(!/^de_[a-z0-9_]+$/.test(map))return null;
 const url='/demo/maps/'+map;
 const [response,upper,lower]=await Promise.all([fetch(url+'.txt'),image(url+'.png'),image(url+'_lower.png')]);
 if(!response.ok||!upper)return null;
 const config=await response.text();
 const field=name=>Number(config.match(new RegExp('"'+name+'"\\s+"(-?[\\d.]+)"','i'))?.[1]);
 const altitude=Number(config.match(/"lower"[^{}]*\{[^{}]*"AltitudeMax"\s+"(-?[\d.]+)"/i)?.[1]);
 const x=field('pos_x'),y=field('pos_y'),scale=field('scale');
 return [x,y,scale].every(Number.isFinite)&&scale>0?{x,y,scale,upper,lower,altitude}:null;
}

function bracket(frames,tick){
 let low=0,high=frames.length-1;
 while(low<high){
  const mid=Math.ceil((low+high)/2);
  if(frames[mid][0]<=tick)low=mid;else high=mid-1;
 }
 return [frames[low],frames[low+1]];
}

function playersAt(frames,tick){
 const [start,next]=bracket(frames,tick);
 if(!next)return start[1];
 const ratio=Math.max(0,Math.min(1,(tick-start[0])/(next[0]-start[0])));
 return start[1].map(player=>{
  const after=next[1].find(other=>other[0]===player[0]);
  if(!after||!player[7]||!after[7]||Math.hypot(after[3]-player[3],after[4]-player[4])>250)return player;
  const result=player.slice();
  for(const index of [3,4,5])result[index]+=(after[index]-player[index])*ratio;
  result[6]+=(((after[6]-player[6]+540)%360)-180)*ratio;
  return result;
 });
}

function blindWindows(frames,endTick){
 const active=new Map(),windows=new Map();
 for(const [tick,players] of frames){
  const blinded=new Map(players.filter(p=>p[7]&&p[15]>0.12).map(p=>[p[0],p[15]]));
  for(const [id,flash] of active)if(blinded.get(id)!==flash.duration){
   flash.end=tick;
   active.delete(id);
  }
  for(const [id,duration] of blinded)if(!active.has(id)){
   const flash={start:tick,end:endTick,duration};
   const list=windows.get(id)||[];
   list.push(flash);windows.set(id,list);active.set(id,flash);
  }
 }
 return windows;
}

function paintBlindIndicator(ctx,x,y,tick,rate,flash,reducedMotion){
 const elapsed=(tick-flash.start)/rate,remaining=(flash.end-tick)/rate;
 const progress=reducedMotion?1:Math.min(1,elapsed/.18);
 const length=5+17*(1-(1-progress)**3);
 ctx.save();
 ctx.globalAlpha=reducedMotion?1:Math.min(1,remaining/.16);
 ctx.fillStyle='#fff';
 ctx.shadowColor='#ffffff85';
 ctx.shadowBlur=6;
 ctx.beginPath();
 ctx.roundRect(x-13-length,y-2,length,4,2);
 ctx.fill();
 ctx.restore();
}

function shotGeometry(marks,frames){
 const latest=new Map();
 for(const event of marks){
  if(event.type==='shot'){
   const player=playersAt(frames,event.t).find(p=>p[0]===event.id);
   if(!player)continue;
   event.origin=player.slice(3,6);
   event.yaw=player[6];
   latest.set(event.id,event);
  }else if(event.type==='impact'){
   const shot=latest.get(event.id);
   if(shot&&event.t-shot.t<=4&&!shot.impact){shot.impact=event.point;event.linked=true}
  }
 }
}

function paintShot(ctx,origin,end,age,hit){
 const [x,y]=origin,dx=end[0]-x,dy=end[1]-y,length=Math.hypot(dx,dy);
 if(length<1)return;
 const ux=dx/length,uy=dy/length,muzzle=[x+7*ux,y+7*uy],a=1-age;
 const tip=hit?end:[x+dx*(.65+.35*age),y+dy*(.65+.35*age)];
 if(Math.hypot(tip[0]-muzzle[0],tip[1]-muzzle[1])<2)return;
 const tracer=ctx.createLinearGradient(...muzzle,...tip);
 tracer.addColorStop(0,'rgba(255,170,85,0)');
 tracer.addColorStop(.22,'rgba(255,169,90,'+(.68*a)+')');
 tracer.addColorStop(.83,'rgba(255,226,155,'+(.92*a)+')');
 tracer.addColorStop(1,'rgba(255,233,194,'+(.25*a)+')');
 ctx.save();
 ctx.strokeStyle=tracer;ctx.lineWidth=1.35;ctx.lineCap='round';
 ctx.beginPath();ctx.moveTo(...muzzle);ctx.lineTo(...tip);ctx.stroke();
 if(age<.68){
  const radius=7-3*age;
  const glow=ctx.createRadialGradient(...muzzle,0,...muzzle,radius);
  glow.addColorStop(0,'rgba(255,248,224,'+a+')');
  glow.addColorStop(.32,'rgba(255,192,102,'+(.68*a)+')');
  glow.addColorStop(1,'rgba(255,153,70,0)');
  ctx.fillStyle=glow;ctx.beginPath();ctx.arc(...muzzle,radius,0,Math.PI*2);ctx.fill();
 }
 if(hit){
  ctx.strokeStyle='rgba(255,211,149,'+(.85*a)+')';
  ctx.beginPath();ctx.arc(...end,2+3*age,0,Math.PI*2);ctx.stroke();
 }
 ctx.restore();
}

function paintFlight(ctx,flight,tick,rate,position,visible){
 const first=flight.points[0][0],linger=rate*.45;
 if(tick<first||tick>flight.end+linger)return;
 const shown=Math.min(tick,flight.end),trail=rate*1.25;
 const fade=1-Math.max(0,tick-flight.end)/linger;
 const [prior,next]=bracket(flight.points,shown);
 const ratio=next?(shown-prior[0])/(next[0]-prior[0]):0;
 const current=prior.slice(1).map((value,i)=>next?value+(next[i+1]-value)*ratio:value);
 const samples=flight.points.filter(point=>point[0]>=shown-trail&&point[0]<shown).concat([[shown,...current]]);
 const color=utilityColors[flight.type]||'#dbe5f2';
 ctx.save();
 ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.lineCap='round';
 for(let i=1;i<samples.length;i++){
  const a=samples[i-1],b=samples[i];
  if(!visible(a[3])||!visible(b[3]))continue;
  ctx.globalAlpha=(.15+.68*Math.max(0,1-(shown-b[0])/trail))*fade;
  ctx.beginPath();ctx.moveTo(...position(a[1],a[2]));ctx.lineTo(...position(b[1],b[2]));ctx.stroke();
 }
 if(visible(current[2])){
  const [x,y]=position(current[0],current[1]);
  ctx.globalAlpha=fade;ctx.beginPath();
  ctx.arc(x,y,tick<=flight.end?3:4+8*(1-fade),0,Math.PI*2);
  if(tick<=flight.end){ctx.fillStyle=color;ctx.fill()}else{ctx.strokeStyle=color;ctx.stroke()}
 }
 ctx.restore();
}

export function mountReplay(root,{id,map,rounds}){
 const score={2:0,3:0};
 const roundButtons=rounds.map(r=>{
  if(r.winnerTeam)score[r.winnerTeam]++;
  return '<button type="button" data-round="'+r.round+'" style="--round-color:'+(colors[r.winner]||'#929aa5')+
   '" aria-label="Round '+r.round+(r.winner?' · vitória '+(r.winner===2?'TR':'CT'):'')+'"><strong>'+r.round+'</strong><small>'+
   (r.winnerTeam?score[2]+'–'+score[3]:(r.winner===2?'TR':r.winner===3?'CT':'—'))+'</small></button>';
 }).join('');
 root.innerHTML='<div class="replay-layout"><div class="replay-map"><canvas tabindex="0" aria-label="Radar da partida" aria-keyshortcuts="Space ArrowLeft ArrowRight [ ]"></canvas>'+
  '<div class="replay-mapbar"><span class="replay-phase"></span><button data-action="floor" hidden></button><button data-action="fit" title="Restaurar zoom">100%</button></div>'+
  '<ol class="replay-killfeed" aria-label="Eliminações recentes" hidden></ol>'+
  '<p class="replay-overlay" role="status">Carregando replay…</p></div>'+
  '<aside class="replay-info" aria-label="Jogadores e economia"><div class="replay-panel-switch" aria-label="Painel do replay">'+
  '<button type="button" data-panel="players" aria-pressed="true">Jogadores</button><button type="button" data-panel="economy" aria-pressed="false">Economia</button></div>'+
  '<div class="replay-roster"></div><div class="replay-equipment"></div></aside></div>'+
  '<section class="replay-controls" aria-label="Controles do replay"><div class="replay-rounds" aria-label="Rounds">'+roundButtons+'</div>'+
  '<div class="replay-scrub"><div class="replay-timeline"><input type="range" min="0" value="0" aria-label="Posição no round"><div class="replay-marks"></div></div><span class="replay-clock">0:00</span></div>'+
  '<div class="replay-command"><div class="replay-transport">'+transport('prev','Round anterior','previous')+
  transport('back','Voltar 5 segundos','back','<small aria-hidden="true">5</small>')+'<button type="button" data-action="play" class="replay-play"></button>'+
  transport('forward','Avançar 5 segundos','forward','<small aria-hidden="true">5</small>')+transport('next','Próximo round','next')+'</div>'+
  '<div class="replay-options"><label class="replay-speed"><span>Velocidade</span><select aria-label="Velocidade"><option value="0.5">0,5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></label>'+
  '<button type="button" data-action="clear" class="replay-selection" title="Limpar seleção" hidden></button></div></div>'+
  '<div class="replay-feed"></div></section>';
 const canvas=root.querySelector('canvas'),ctx=canvas.getContext('2d');
 const overlay=root.querySelector('.replay-overlay'),slider=root.querySelector('.replay-timeline input'),clock=root.querySelector('.replay-clock');
 const ink=annotationTools(canvas,root.querySelector('.replay-map'),draw);
 const roster=root.querySelector('.replay-roster'),equipment=root.querySelector('.replay-equipment'),feed=root.querySelector('.replay-feed');
 const play=root.querySelector('[data-action=play]'),floorButton=root.querySelector('[data-action=floor]'),fit=root.querySelector('[data-action=fit]');
 const previous=root.querySelector('[data-action=prev]'),nextRound=root.querySelector('[data-action=next]');
 const phase=root.querySelector('.replay-phase'),selectionButton=root.querySelector('[data-action=clear]');
 const killfeed=root.querySelector('.replay-killfeed');
 let calibration=null,round=null,roundIndex=0,tick=0,playing=false,speed=1,last=0,frameId,disposed=false,request=0;
 let selected=null,lowerFloor=false,zoom=1,offset=[0,0],drag=null,markers=[],statsKey='',fallback=null;
 let targets=[],rosterNames=new Map(),killsByPlayer=new Map();
 let deathEvents=[],rosterSides=new Map(),icons=new Set(),killfeedKey='';
 let panel='players',buyPlayers=[];
 let flashesByPlayer=new Map();
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const resize=new ResizeObserver(draw);
 resize.observe(canvas);
 overview(map).then(value=>{
  if(disposed)return;
  calibration=value;
  floorButton.hidden=!value?.lower||!Number.isFinite(value.altitude);
  floorButton.textContent='Superior';
  draw();
 }).catch(()=>{});
 availableEquipment().then(list=>{
  if(disposed)return;
  icons=list;killfeedKey='';statsKey='';draw();
 });

 function setPlaying(value){
  playing=value&&Boolean(round);
  ink.enabled(Boolean(round)&&!playing);
  if(playing)draw();
  play.innerHTML=glyph(playing?'pause':'play');
  play.setAttribute('aria-label',playing?'Pausar':'Reproduzir');
  play.title=play.getAttribute('aria-label')+' (Espaço)';
 }
 function seek(value){
  if(!round)return;
  tick=Math.max(0,Math.min(round.duration,value));
  draw();
 }
 async function load(index){
  if(index<0||index>=rounds.length)return;
  const token=++request;
  roundIndex=index;round=null;setPlaying(false);statsKey='';killsByPlayer=new Map();targets=[];deathEvents=[];buyPlayers=[];
  killfeedKey='';killfeed.replaceChildren();killfeed.hidden=true;
  roster.innerHTML='';equipment.innerHTML='';feed.textContent='Carregando eventos…';
  previous.disabled=index===0;nextRound.disabled=index===rounds.length-1;
  overlay.hidden=false;overlay.textContent='Carregando round '+rounds[index].round+'…';
  slider.disabled=true;play.disabled=true;
  root.querySelector('.replay-marks').replaceChildren();
  root.querySelectorAll('[data-round]').forEach(button=>{
   const current=Number(button.dataset.round)===rounds[index].round;
   button.setAttribute('aria-pressed',String(current));
   if(current){
    const strip=button.parentElement;
    if(button.offsetLeft<strip.scrollLeft||button.offsetLeft+button.offsetWidth>strip.scrollLeft+strip.clientWidth)strip.scrollLeft=button.offsetLeft-strip.clientWidth/2;
   }
  });
  try{
   const response=await demoFetch('/__demo-replay/'+id+'/'+rounds[index].round);
   const data=await response.json();
   if(!response.ok)throw Error(data.error);
   if(disposed||token!==request)return;
   round=data;
   flashesByPlayer=blindWindows(data.frames,data.duration);
   const buyFrame=data.frames.find(([time])=>time>=data.liveAt);
   buyPlayers=buyFrame?.[1]??[];
   rosterNames=new Map();rosterSides=new Map();
   const nameOwners=new Map();
   const bounds=[Infinity,Infinity,-Infinity,-Infinity];
   for(const [,players] of round.frames)for(const p of players){
    if(!rosterNames.has(p[0])){
     rosterNames.set(p[0],p[1]);
     rosterSides.set(p[0],p[2]);
     nameOwners.set(p[1],nameOwners.has(p[1])?null:p[0]);
    }
    bounds[0]=Math.min(bounds[0],p[3]);bounds[1]=Math.min(bounds[1],p[4]);
    bounds[2]=Math.max(bounds[2],p[3]);bounds[3]=Math.max(bounds[3],p[4]);
   }
   const scale=Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1],256)/880;
   fallback={x:(bounds[0]+bounds[2])/2-scale*512,y:(bounds[1]+bounds[3])/2+scale*512,scale};
   markers=round.marks.map(mark=>{
    if(!['death','plant'].includes(mark.type))return mark;
    const [sample]=bracket(round.frames,mark.t);
    const player=sample[1].find(p=>p[0]===mark.id&&p[7])||playersAt(round.frames,Math.max(0,mark.t-1)).find(p=>p[0]===mark.id);
    return {...mark,point:player?.slice(3,6),attackerId:mark.attackerId??nameOwners.get(mark.attacker)};
   });
   deathEvents=markers.filter(mark=>mark.type==='death');
   shotGeometry(markers,round.frames);
   for(const mark of deathEvents)if(mark.attackerId&&mark.attackerId!==mark.id){
    const kills=killsByPlayer.get(mark.attackerId)||[];
    kills.push(mark);killsByPlayer.set(mark.attackerId,kills);
   }
   showEvents();
   overlay.hidden=true;slider.max=round.duration;slider.disabled=false;play.disabled=false;
   ink.enabled(true);
   seek(0);
  }catch(error){
   if(token===request&&!disposed)overlay.textContent=error.message;
  }
 }

 function showEvents(){
  const label=selected?rosterNames.get(selected):null;
  const kills=label?(killsByPlayer.get(selected)||[]):[];
  selectionButton.hidden=!label;
  if(label)selectionButton.innerHTML=glyph('aim')+'<span>'+esc(label)+'</span>';
  feed.innerHTML=label?'<strong>'+kills.length+' '+(kills.length===1?'kill':'kills')+'</strong>'+
   (kills.length?'<div class="replay-kills">'+kills.map(m=>'<button type="button" data-tick="'+m.t+'" title="'+esc(m.weapon||'')+'">'+
    '<time>'+time(m.t/round.tickRate)+'</time><span>'+esc(m.victim)+'</span></button>').join('')+'</div>':'<span>Nenhuma eliminação neste round</span>'):'<span>Selecione um jogador para ver suas eliminações no round.</span>';
  const marks=markers.filter(m=>['plant','defuse','explode'].includes(m.type)||m.type==='death'&&(!label||m.id===selected||kills.includes(m)));
  root.querySelector('.replay-marks').innerHTML=marks.map(m=>{
   const symbol=m.type==='death'?(label&&m.id===selected?'death':'skull'):'objective';
   const description=m.victim?(symbol==='death'?'Morte de ':'Abate: ')+m.victim:
    m.type==='plant'?'Bomba plantada':m.type==='defuse'?'Bomba desarmada':'Bomba explodiu';
   return '<button type="button" class="replay-mark replay-mark-'+symbol+'" data-tick="'+m.t+'" style="left:'+100*m.t/Math.max(round.duration,1)+'%" aria-label="'+
    esc(description)+'" title="'+esc(description)+'">'+glyph(symbol)+'</button>';
  }).join('');
 }

 function updateKillfeed(){
  const recent=deathEvents.filter(mark=>mark.t<=tick&&tick-mark.t<6*round.tickRate).slice(-4).reverse();
  const key=recent.map(mark=>mark.t+':'+mark.id).join(',');
  if(key===killfeedKey)return;
  killfeedKey=key;
  killfeed.hidden=!recent.length;
  killfeed.innerHTML=recent.map(m=>{
   const raw=String(m.weapon||'').toLowerCase().replace(/^weapon_/,'');
   const weapon=icons.has(raw)?raw:(weaponAliases[raw]??(raw.startsWith('knife_')?'knife':''));
   const cause=raw?raw.replace(/_/g,' '):'Causa desconhecida';
   const icon=icons.has(weapon)?'<img class="replay-kill-weapon" src="'+equipmentRoot+weapon+'.svg" alt="'+esc(cause)+'" title="'+esc(cause)+'">':
    '<span class="replay-kill-cause">'+esc(cause)+'</span>';
   const team=rosterSides.get(m.attackerId),victimTeam=rosterSides.get(m.id);
   const headshot=m.headshot&&icons.has('icon_headshot')?'<img class="replay-kill-headshot" src="'+equipmentRoot+'icon_headshot.svg" alt="Headshot" title="Headshot">':'';
   return '<li style="--attacker:'+(colors[team]||'#ced8e6')+';--victim:'+(colors[victimTeam]||'#ced8e6')+'">'+
    '<span class="replay-kill-attacker">'+esc(m.attacker||'Ambiente')+'</span>'+icon+headshot+'<span class="replay-kill-victim">'+esc(m.victim)+'</span></li>';
  }).join('');
 }

 function selectPlayer(id){
  if(!round)return;
  selected=selected===id?null:id;
  showEvents();draw();
 }

 function weaponId(value){
  if(!value)return null;
  const raw=value.toLowerCase().replace(/^weapon_/,'');
  const compact=raw.replace(/[^a-z0-9]/g,'');
  const knife=raw.includes('knife')?'knife_'+compact.replace(/knife/g,''):'';
  return [raw,displayWeaponAliases[compact],compact,knife,raw.includes('knife')?'knife':null].find(name=>icons.has(name));
 }

 function equipmentIcon(id,label){
  return '<img class="replay-weapon-icon" src="'+equipmentRoot+id+'.svg" alt="'+esc(label)+'" title="'+esc(label)+'">';
 }

 function weaponIcon(value){
  const id=weaponId(value);
  return id?equipmentIcon(id,value):
   '<span class="replay-weapon-name" title="'+esc(value)+'">'+esc(value)+'</span>';
 }

 function playerRow(p){
  const inventory=p[12]||[];
  const active=weaponId(p[11]);
  const weapons=[...inventory,p[11]].filter(Boolean).map(name=>({name,id:weaponId(name)}));
  const loadout=[weapons.find(w=>pistolIcons.has(w.id)),weapons.find(w=>primaryIcons.has(w.id))].filter(Boolean);
  const health=p[7]&&Number.isFinite(p[8])?Math.max(0,Math.min(100,p[8])):0;
  const flashCount=inventory.filter(name=>weaponId(name)==='flashbang').length;
  const armor=p[7]&&p[9]>0?equipmentIcon('armor','Colete · '+p[9]):'';
  const helmet=p[7]&&p[13]?equipmentIcon('helmet','Capacete'):'';
  return '<button type="button" class="replay-player" data-watch="'+esc(p[0])+'" aria-pressed="'+(p[0]===selected)+'" '+(p[7]?'':'data-dead')+'>'+
   '<span class="replay-player-head"><strong>'+esc(p[1])+'</strong><span class="replay-player-weapons">'+
   (p[7]?loadout.map(weapon=>'<span class="'+(weapon.id===active?'replay-active-weapon':'')+'">'+equipmentIcon(weapon.id,weapon.name)+'</span>').join(''):'<small>Eliminado</small>')+'</span></span>'+
   '<span class="replay-player-health" title="'+health+' HP" role="meter" aria-label="Vida" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+health+'" style="--hp:'+health+'%"></span>'+
   '<span class="replay-player-foot"><span class="replay-player-armor">'+armor+helmet+'<span>'+money(p[10])+'</span></span>'+
   (p[7]&&flashCount?'<span class="replay-player-flashes">'+equipmentIcon('flashbang',flashCount+' flash'+(flashCount===1?'':'es'))+(flashCount>1?flashCount:'')+'</span>':'')+'</span></button>';
 }

 function rosterPanel(players){
  return [2,3].map(side=>'<section class="replay-team" style="--side:'+colors[side]+'"><h3>'+(side===2?'TR':'CT')+'</h3>'+
   players.filter(p=>p[2]===side).map(playerRow).join('')+'</section>').join('');
 }

 function economyPanel(players){
  const legacy=players.length>0&&!players.some(p=>p.length>16);
  const label=legacy?'<p class="replay-econ-note">Reimporte a demo para carregar gastos e equipamento.</p>':'';
  const sides=[2,3];
  const teams=sides.map(side=>players.filter(p=>p[2]===side));
  const totals=[['Saldo inicial',teams,16,'Saldo no início do round'],['Saldo atual',teams,10,'Saldo no momento atual'],
   ['Gasto',teams,17,'Gasto no round até este momento'],['Equip. após compra',sides.map(side=>buyPlayers.filter(p=>p[2]===side)),18,'Valor do equipamento no fim da fase de compra']];
  const summary='<table class="replay-econ-summary" aria-label="Economia por lado"><thead><tr><th scope="col">Comparativo</th>'+
   '<th scope="col">TR</th><th scope="col">CT</th></tr></thead><tbody>'+
   totals.map(([name,groups,index,help])=>'<tr><th scope="row" title="'+help+'">'+name+'</th>'+
    groups.map(group=>'<td>'+money(sumMoney(group,index))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  return label+summary+sides.map((side,index)=>{
   const team=teams[index];
   return '<section class="replay-team replay-econ-team" style="--side:'+colors[side]+'"><h3>'+(side===2?'TR':'CT')+'</h3>'+
    '<div class="replay-econ-columns" aria-hidden="true"><span>Jogador</span><span>Saldo</span><span>Gasto</span></div>'+
    team.map(p=>'<button type="button" class="replay-econ-player" data-watch="'+esc(p[0])+'" aria-pressed="'+(p[0]===selected)+'"><strong>'+esc(p[1])+
     '</strong><span aria-label="Saldo '+money(p[10])+'">'+money(p[10])+'</span><span aria-label="Gasto '+money(p[17])+'">'+money(p[17])+'</span></button>').join('')+'</section>';
  }).join('');
 }

 function updatePanels(players){
  const player=players.find(p=>p[0]===selected);
  const state=JSON.stringify(players.map(p=>[p[0],p[2],...p.slice(7,15),...p.slice(16)]))+selected+panel;
  if(statsKey!==state){
   statsKey=state;
   const active=roster.contains(document.activeElement)?document.activeElement.dataset.watch:null;
   roster.innerHTML=panel==='economy'?economyPanel(players):rosterPanel(players);
   equipment.innerHTML=player?'<h3>'+esc(player[1])+'</h3>'+
    (panel==='economy'?'<p>Saldo '+money(player[10])+' · Gasto '+money(player[17])+'</p><p>Equipamento neste momento '+money(player[18])+'</p>':
    '<p>'+esc(player[8]??'—')+' HP · '+esc(player[9]??'—')+' colete'+(player[13]?' · capacete':'')+(player[14]?' · kit':'')+' · '+money(player[10])+'</p>'+
    '<div class="replay-inventory">'+(player[12].length?player[12].map(weaponIcon).join(''):'<small>Sem equipamento</small>')+'</div>'):
    '<p>Selecione um jogador para ver o '+(panel==='economy'?'saldo e os gastos.':'equipamento.')+'</p>';
   if(active)[...roster.querySelectorAll('[data-watch]')].find(button=>button.dataset.watch===active)?.focus({preventScroll:true});
  }
 }

 function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(devicePixelRatio||1,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle='#10151d';ctx.fillRect(0,0,w,h);
  const railWidth=w>=690?root.querySelector('.replay-info').offsetWidth+18:0;
  const scale=Math.min(Math.max(w-2*railWidth,w*.48),h)/1024*1.085*zoom;
  const left=(w-1024*scale)/2+offset[0],top=(h-1024*scale)/2+offset[1];
  const config=calibration||fallback;
  const position=(x,y)=>[left+(x-config.x)/config.scale*scale,top+(config.y-y)/config.scale*scale];
  const visible=z=>!calibration?.lower||!Number.isFinite(calibration.altitude)||(z<calibration.altitude)===lowerFloor;
  if(calibration){
   const radar=lowerFloor&&calibration.lower?calibration.lower:calibration.upper;
   ctx.drawImage(radar,left,top,1024*scale,1024*scale);
  }else if(round){
   ctx.strokeStyle='#273344';
   for(let i=0;i<=8;i++){
    ctx.beginPath();ctx.moveTo(left+i*128*scale,top);ctx.lineTo(left+i*128*scale,top+1024*scale);ctx.stroke();
    ctx.beginPath();ctx.moveTo(left,top+i*128*scale);ctx.lineTo(left+1024*scale,top+i*128*scale);ctx.stroke();
   }
   ctx.fillStyle='#a6b5c7';ctx.font='12px system-ui';ctx.fillText('Mapa sem radar disponível · grade de posições',12,h-12);
  }
  if(!round)return;
  const players=playersAt(round.frames,tick);
  const events=markers.filter(m=>m.t<=tick);
  const dead=new Set(events.filter(m=>m.type==='death').map(m=>m.id));
  const shown=players.map(p=>{if(!dead.has(p[0])||!p[7])return p;const copy=p.slice();copy[7]=false;return copy});
  const byId=new Map(shown.map(p=>[p[0],p]));
  const circle=(x,y,r,fill,stroke)=>{
   ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.3;ctx.stroke()}
  };
  for(const smoke of round.smokes)if(smoke.t<=tick&&tick<=smoke.until&&visible(smoke.point[2])){
   const [x,y]=position(...smoke.point),r=Math.max(7,140/config.scale*scale);
   const mist=ctx.createRadialGradient(x,y,0,x,y,r);
   mist.addColorStop(0,'#aab7c4ce');mist.addColorStop(1,'#8492a333');
   circle(x,y,r,mist,'#b0bfd466');
  }
  for(const flight of round.flights||[])paintFlight(ctx,flight,tick,round.tickRate,position,visible);
  let bomb=null;
  for(const mark of events){
   if(mark.type==='plant')bomb=mark;
   if(mark.type==='defuse'||mark.type==='explode')bomb=null;
   if(['flash','he','fire'].includes(mark.type)&&tick-mark.t<(mark.type==='fire'?7:0.35)*round.tickRate&&visible(mark.point[2])){
    const [x,y]=position(...mark.point);
    circle(x,y,mark.type==='fire'?12:15,mark.type==='flash'?'#e9f6ff65':'#fa925b65');
   }
   if(mark.type==='death'&&mark.point&&visible(mark.point[2])){
    const [x,y]=position(...mark.point);
    ctx.strokeStyle=byId.has(mark.id)?colors[byId.get(mark.id)[2]]:'#e7cfb4';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(x-4,y-4);ctx.lineTo(x+4,y+4);ctx.moveTo(x+4,y-4);ctx.lineTo(x-4,y+4);ctx.stroke();
    if(tick-mark.t<26)circle(x,y,8+(tick-mark.t)/3,null,'#ff9b9b');
   }
   if(mark.type==='impact'&&!mark.linked&&tick-mark.t<12&&visible(mark.point[2])){
    const [x,y]=position(...mark.point);circle(x,y,3,'#ffda9e');
   }
   if(mark.type==='shot'&&mark.origin&&tick-mark.t<.18*round.tickRate&&visible(mark.origin[2])){
    const origin=position(...mark.origin),angle=mark.yaw*Math.PI/180;
    const hit=mark.impact&&visible(mark.impact[2]);
    const end=hit?position(...mark.impact):[origin[0]+25*Math.cos(angle),origin[1]-25*Math.sin(angle)];
    paintShot(ctx,origin,end,(tick-mark.t)/(.18*round.tickRate),hit);
   }
  }
  if(bomb?.point&&visible(bomb.point[2])){
   const [x,y]=position(...bomb.point);
   circle(x,y,8,'#332019','#ffab58');ctx.fillStyle='#ffe2b9';ctx.font='bold 10px system-ui';ctx.textAlign='center';ctx.fillText('C4',x,y+3);ctx.textAlign='left';
  }
  targets=[];
  const labels=[];
  for(const p of shown){
   if(!p[7]||!visible(p[5]))continue;
   const [x,y]=position(p[3],p[4]),angle=p[6]*Math.PI/180,color=colors[p[2]];
   targets.push({id:p[0],x,y});
   if(p[0]===selected)circle(x,y,11,null,'#ffffff');
   const flash=flashesByPlayer.get(p[0])?.find(event=>event.start<=tick&&tick<event.end);
   if(flash)paintBlindIndicator(ctx,x,y,tick,round.tickRate,flash,reducedMotion.matches);
   circle(x,y,6,color,'#10151d');
   ctx.strokeStyle=color;ctx.lineWidth=1.7;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+11*Math.cos(angle),y-11*Math.sin(angle));ctx.stroke();
   labels.push({id:p[0],name:p[1],x,y});
  }
  ctx.font='600 11px system-ui';ctx.lineWidth=3;ctx.strokeStyle='#10151d';ctx.fillStyle='#f3f7fb';
  const occupied=[];
  labels.sort((a,b)=>Number(b.id===selected)-Number(a.id===selected));
  for(const {name,x,y} of labels){
   const w=ctx.measureText(name).width;
   const slots=[[x+9,y-7],[x-w-9,y-7],[x+9,y+16],[x-w-9,y+16],[x-w/2,y-16],[x-w/2,y+25]];
   const slot=slots.find(([left,base])=>left>=2&&left+w<=canvas.clientWidth-2&&base>=12&&base<=canvas.clientHeight-2&&
    !occupied.some(([l,b,width])=>left<l+width+3&&left+w+3>l&&Math.abs(base-b)<13));
   if(!slot)continue;
   const [left,base]=slot;
   ctx.strokeText(name,left,base);ctx.fillText(name,left,base);
   occupied.push([left,base,w]);
  }
  if(!playing)ink.paint(ctx,left,top,scale);
  const paintTick=Math.round(tick);
  slider.value=paintTick;slider.setAttribute('aria-valuetext',time(tick/round.tickRate));
  slider.style.setProperty('--progress',100*tick/Math.max(round.duration,1)+'%');
  const t=tick/round.tickRate;
  clock.textContent=time(t)+' / '+time(round.duration/round.tickRate);
  phase.textContent='Round '+round.number+(tick<round.liveAt?' · Compra':'');
  updatePanels(shown);
  updateKillfeed();
 }

 function animate(now){
  if(disposed||!root.isConnected){resize.disconnect();return}
  if(playing&&round&&last){
   seek(tick+Math.min(now-last,100)*speed*round.tickRate/1000);
   if(tick>=round.duration)setPlaying(false);
  }
  last=now;frameId=requestAnimationFrame(animate);
 }
 slider.oninput=()=>seek(Number(slider.value));
 root.querySelector('.replay-speed select').onchange=event=>{speed=Number(event.target.value)};
 root.onclick=event=>{
  const button=event.target.closest('button');
  if(!button)return;
  if(button.dataset.panel&&button.dataset.panel!==panel){
   panel=button.dataset.panel;
   root.querySelectorAll('[data-panel]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.panel===panel)));
   roster.scrollTop=0;draw();
   return;
  }
  if('round' in button.dataset)void load(rounds.findIndex(r=>r.round===Number(button.dataset.round)));
  if('tick' in button.dataset){setPlaying(false);seek(Number(button.dataset.tick))}
  if(button.dataset.watch)selectPlayer(button.dataset.watch);
  switch(button.dataset.action){
   case 'play':if(round&&tick>=round.duration)seek(0);setPlaying(!playing);break;
   case 'prev':void load(roundIndex-1);break;
   case 'next':void load(roundIndex+1);break;
   case 'back':if(round)seek(tick-5*round.tickRate);break;
   case 'forward':if(round)seek(tick+5*round.tickRate);break;
   case 'clear':selectPlayer(null);break;
   case 'fit':zoom=1;offset=[0,0];fit.textContent='100%';draw();break;
   case 'floor':ink.reset();lowerFloor=!lowerFloor;floorButton.textContent=lowerFloor?'Inferior':'Superior';draw();break;
  }
 };
 canvas.onwheel=event=>{
  event.preventDefault();
  zoom=Math.max(1,Math.min(4,zoom*Math.exp(-event.deltaY/600)));
  if(zoom===1)offset=[0,0];
  fit.textContent=Math.round(zoom*100)+'%';draw();
 };
 canvas.onpointerdown=event=>{
  if(event.button!==0&&event.button!==1)return;
  if(event.button===1)event.preventDefault();
  drag=[event.clientX,event.clientY,...offset];
  if(!ink.start(event))canvas.setPointerCapture(event.pointerId);
 };
 canvas.onpointermove=event=>{if(!ink.move(event)&&drag&&zoom>1){offset=[drag[2]+event.clientX-drag[0],drag[3]+event.clientY-drag[1]];draw()}};
 canvas.onpointerup=event=>{
  if(!ink.stop(event)&&event.button===0&&drag&&Math.hypot(event.clientX-drag[0],event.clientY-drag[1])<5){
   const bounds=canvas.getBoundingClientRect(),x=event.clientX-bounds.left,y=event.clientY-bounds.top;
   const hit=targets.reduce((nearest,p)=>{
    const distance=Math.hypot(p.x-x,p.y-y);
    return distance<nearest.distance?{id:p.id,distance}:nearest;
   },{id:null,distance:13});
   if(hit.id)selectPlayer(hit.id);
  }
  drag=null;
 };
 canvas.onlostpointercapture=event=>{drag=null;ink.stop(event,true)};
 root.onkeydown=event=>{
  if(ink.keydown(event))return;
  if(!round||event.target.matches('select,input')||event.altKey||event.ctrlKey||event.metaKey)return;
  if(event.key===' '&&event.target.matches('button'))return;
  const action={' ':'play',ArrowLeft:'back',ArrowRight:'forward','[':'prev',']':'next'}[event.key];
  if(action){event.preventDefault();root.querySelector('[data-action='+action+']').click()}
 };
 frameId=requestAnimationFrame(animate);
 void load(0);
 return ()=>{disposed=true;resize.disconnect();cancelAnimationFrame(frameId)};
}
import {demoFetch} from './transport.js';
import {annotationTools} from './annotations.js';

