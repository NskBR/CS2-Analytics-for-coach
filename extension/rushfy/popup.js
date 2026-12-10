
const $=id=>document.getElementById(id);
let capture=null;
const pairing=$('pair'),year=$('year'),send=$('send'),status=$('status'),preview=$('preview');
chrome.storage.session.get('pairing').then(saved=>pairing.value=saved.pairing??'').catch(()=>{});
pairing.onchange=()=>chrome.storage.session.set({pairing:pairing.value.trim()}).catch(()=>{});

function extractProfile(yearHint){
 const url=new URL(location.href);
 const match=url.pathname.match(/^\/jogador\/([a-z0-9_-]+)\/?$/i);
 if(!['rushfy.gg','www.rushfy.gg'].includes(url.hostname))throw Error('Abra uma página da Rushfy.');
 const visible=node=>node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden';
 const trim=(value,max)=>String(value??'').replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
 const normalize=value=>trim(value,240).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/gi,'').toLowerCase();
 if(!match)return extractScoreboard();
 const slug=match[1].toLowerCase();
 const name=trim(document.querySelector('meta[property="og:title"]')?.content?.split(/\s+\(|\s*[:|]/)[0]||document.querySelector('h1')?.innerText?.split('\n')[0]||slug,150);
 const roleLabel=[...document.querySelectorAll('dt')].find(node=>normalize(node.textContent)==='funcao');
 const role=trim(roleLabel?.nextElementSibling?.textContent,60)||null;

 function extractScoreboard(){
  const columns={
   kills:['k','kills','abates'],deaths:['d','deaths','mortes'],assists:['a','assist','assists','assistencias'],
   rating:['hltv','rating','hltvrating','ratinghltv','rating20','rating21','rating30'],kast:['kast'],damage:['danototal','damage','totaldamage'],
   adr:['adr','danoporround'],headshots:['headshots','abatescomheadshot'],hsPercent:['hs']
  };
  const metric=(value,max=1000)=>{
   const initial=String(value??'').trim().match(/^-?\d+(?:[.,]\d+)?/);
   if(!initial)return null;
   const parsed=Number(initial[0].replace(',','.'));
   return parsed>=0&&parsed<=max?parsed:null;
  };
  const value=node=>node?.innerText||node?.textContent||'';
  function describe(row){
   const cells=[...row.children];
   const indexed=Object.fromEntries(Object.entries(columns).map(([name,aliases])=>[name,cells.findIndex(item=>aliases.includes(normalize(value(item))))]));
   return indexed.kills>=0&&indexed.deaths>=0?{cells,indexed}:null;
  }
  const nameFor=cell=>{
   const link=[...cell.querySelectorAll('a[href]')].find(link=>visible(link)&&/\/(?:jogador|players)\//.test(link.getAttribute('href')||''));
   const label=(value(link)||value(cell)).split(/\n/).map(line=>line.replace(/\p{Regional_Indicator}/gu,'').trim()).find(Boolean);
   return trim(label,120);
  };
  const groups=new Map();
  function readRows(rows,fallback=''){
   let header=null,team='',players=[];
   function flush(){
    if(!players.length)return;
    const label=team||fallback;
    const key=label?normalize(label):'group-'+groups.size;
    if(!groups.has(key)||groups.get(key).players.length<players.length)groups.set(key,{name:label,players});
    players=[];
   }
   for(const row of rows){
    if(!visible(row))continue;
    const next=describe(row);
    if(next){
     flush();header=next.indexed;
     const label=trim(value(next.cells[0]).split('\n')[0],100);
     team=['','jogador','jogadores','player','players','time','team'].includes(normalize(label))?'':label;
     continue;
    }
    if(!header)continue;
    const cells=[...row.children];
    const flips=cell=>cell?[...cell.querySelectorAll('.flip-stat')].filter(visible).map(node=>node.textContent.trim()):[];
    const at=name=>{
     const cell=cells[header[name]];
     return flips(cell)[0]||cell?.textContent||'';
    };
    const kills=metric(at('kills'),500),deaths=metric(at('deaths'),300),name=nameFor(cells[0]||row);
    if(!name||!Number.isInteger(kills)||!Number.isInteger(deaths)||players.some(player=>normalize(player.name)===normalize(name)))continue;
    const damageText=value(cells[header.damage]);
    const damageParts=flips(cells[header.damage]);
    const adrParts=flips(cells[header.adr]);
    const damageLine=(damageParts[0]||damageText.trim().split(/\n/)[0]).replace(/(?<=\d)[.,](?=\d{3}(?:\D|$))/g,'');
    const embeddedAdr=damageText.match(/(\d+(?:[.,]\d+)?)\s*(?:↑|↓|↗|↘|▲|▼)?\s*ADR\b/i);
    const hsPercent=metric(at('hsPercent'),100);
    const inferredHs=hsPercent==null?null:Math.round(kills*hsPercent/100);
    const hs=metric(at('headshots'),500)??(kills&&inferredHs!==null&&Math.abs(100*inferredHs/kills-hsPercent)<0.02?inferredHs:null);
    const assists=metric(at('assists'),500);
    players.push({name,kills,deaths,assists:Number.isInteger(assists)?assists:null,headshots:Number.isInteger(hs)&&hs<=kills?hs:null,
     damage:metric(damageLine,150000)??metric(adrParts.length===2?adrParts[0]:null,150000),
     adr:metric(adrParts.at(-1)??at('adr'))??metric(damageParts.length===2?damageParts[1]:embeddedAdr?.[1]),
     kast:metric(at('kast'),100),rating:metric(at('rating'),20)});
   }
   flush();
  }
  for(const table of document.querySelectorAll('table,[role=table],[role=grid]')){
   if(!visible(table))continue;
   const fallback=trim(value(table.querySelector('caption'))||value(table.closest('section')?.querySelector('h2,h3')),100);
   readRows([...table.querySelectorAll('tr,[role=row]')],fallback);
  }
  if(groups.size<2){
   const rows=new Set();
   const leaves=[...document.querySelectorAll('div,span,th,button')].filter(node=>visible(node)&&['kills','abates'].includes(normalize(value(node))));
   for(const leaf of leaves){
    for(let node=leaf.parentElement,depth=0;node&&depth<6;node=node.parentElement,depth++){
     if(describe(node)){rows.add(node);break}
    }
   }
   for(const row of rows){
    const parent=row.parentElement;
    if(parent)readRows([...parent.children]);
    const next=parent?.nextElementSibling;
    if(next&&!describe(next)&&next.children.length)readRows([row,...next.children]);
   }
  }
  const teams=[...groups.values()].filter(group=>group.players.length<=12);
  if(!teams.length)throw Error('Não encontrei os jogadores no placar. Abra Placar → Geral → Todos, espere os números carregarem e extraia novamente.');
  const top=document.body.innerText.slice(0,6500).split(/\n\s*Placar\s*(?:\n|$)/i)[0];
  const meta=document.querySelector('meta[property="og:description"]')?.content||'';
  const dateText=top+'\n'+meta;
  const months={jan:'01',fev:'02',mar:'03',abr:'04',mai:'05',jun:'06',jul:'07',ago:'08',set:'09',out:'10',nov:'11',dez:'12'};
  const namedDate=dateText.match(/\b(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?\s+(?:de\s+)?(20\d{2})\b/i);
  const numericDate=dateText.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  const isoDate=dateText.match(/\b20\d{2}-\d\d-\d\d\b/)?.[0];
  const date=isoDate||(namedDate?namedDate[3]+'-'+months[namedDate[2].toLowerCase()]+'-'+namedDate[1].padStart(2,'0'):numericDate?numericDate[3]+'-'+numericDate[2].padStart(2,'0')+'-'+numericDate[1].padStart(2,'0'):'');
  const maps=['Ancient','Anubis','Cache','Dust2','Inferno','Mirage','Nuke','Overpass','Train','Vertigo','Thera','Tuscan','Cobblestone'];
  const normalizeMap=text=>normalize(text).replace(/^de/,'');
  const mapPattern=maps.map(map=>map==='Dust2'?'Dust\\s*2':map).join('|');
  const bestOf=(top+'\n'+meta).match(/\b(?:melhor\s+de|MD|BO)\s*(\d+)\b/i);
  const singleMap=bestOf?.[1]==='1'||!bestOf;
  const mapMatch=singleMap&&(top.match(new RegExp('rounds?\\s*[·•:\\u2014-]?\\s*('+mapPattern+')\\b','i'))||top.match(new RegExp('\\b('+mapPattern+')\\b','i')));
  const map=mapMatch?maps.find(item=>normalizeMap(item)===normalizeMap(mapMatch[1]))||'':'';
  const score=singleMap?top.match(/(?:^|\n)\s*(\d(?:[ \t\n]*\d){0,2})\s*:\s*(\d(?:[ \t\n]*\d){0,2})\s*(?:\n|$)[\s\S]{0,40}?\brounds?\b/i):null;
  const headerTeams=teams.slice(0,2).map(group=>group.name?top.toLowerCase().indexOf(group.name.toLowerCase()):-1);
  const canSet=score&&teams.length===2&&headerTeams.every(position=>position>=0)&&headerTeams[0]!==headerTeams[1];
  const sortedTeamIndices=canSet?(headerTeams[0]<headerTeams[1]?[0,1]:[1,0]):[];
  const references=url.pathname.replace(/\/$/,'')+url.hash.slice(0,60);
  return {scoreboard:{teams:teams.map((group,index)=>{
   const order=sortedTeamIndices.indexOf(index);
   return {...group,won:order<0?null:Number(score[order+1].replace(/\s/g,'')),lost:order<0?null:Number(score[2-order].replace(/\s/g,''))};
  }),date,map,reference:references.startsWith('/')?references:''}};
 }

 const aliases={
  date:['data','date'],opponent:['adversario','opponent'],map:['mapa','map'],score:['placar','score'],
  kd:['kd','kdratio','killsdeaths','abatesmortes'],kills:['kills','abates','k'],deaths:['deaths','mortes','d'],
  adr:['adr','danoporround'],kast:['kast'],rating:['rating'],competition:['campeonato','torneio','competition','event']
 };
 const tables=[...document.querySelectorAll('table,[role=table]')].filter(visible);
 const findRows=table=>[...table.querySelectorAll('tr,[role=row]')];
 const headers=table=>{
  const header=findRows(table).find(row=>row.querySelector('th,[role=columnheader]'));
  return header?[...header.querySelectorAll('th,[role=columnheader]')].map(node=>normalize(node.innerText)):[];
 };
 const table=tables.find(item=>{
  const h=headers(item).filter(Boolean);
  return ['date','map','opponent','score'].every(key=>aliases[key].some(label=>h.includes(label)))&&
    (aliases.kd.some(label=>h.includes(label))||['kills','deaths'].every(key=>aliases[key].some(label=>h.includes(label))));
 });
 if(!table)throw Error('Não encontrei a tabela de mapas visível neste perfil.');
 const h=headers(table);
 const indices=Object.fromEntries(Object.entries(aliases).map(([key,options])=>[key,h.findIndex(label=>options.includes(label))]));
 function optional(text,percent=false){
  const raw=trim(text,30);
  if(!/^\d+(?:[.,]\d+)?%?$/.test(raw))return null;
  const n=Number(raw.replace('%','').replace(',','.'));
  return Number.isFinite(n)&&(!percent||n<=100)?n:null;
 }
 function dateFor(cell,competition){
  const raw=cell?.querySelector('time[datetime]')?.getAttribute('datetime')||cell?.innerText||'';
  const iso=raw.match(/\b(20\d{2})-(\d\d)-(\d\d)\b/);
  if(iso)return iso[1]+'-'+iso[2]+'-'+iso[3];
  const date=raw.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/);
  if(!date)return null;
  const eventYears=[...new Set((competition||'').match(/\b20\d{2}\b/g)||[])];
  const y=date[3]||(Number.isInteger(yearHint)?yearHint:eventYears.length===1?eventYears[0]:null);
  if(!y)return null;
  return y+'-'+date[2].padStart(2,'0')+'-'+date[1].padStart(2,'0');
 }
 const rows=[];
 let skipped=0,missingDate=0;
 for(const row of findRows(table).filter(visible)){
  const cells=[...row.querySelectorAll('td,[role=cell]')];
  if(!cells.length)continue;
  const cell=key=>cells[indices[key]],text=key=>cell(key)?.innerText||'';
  const opponentLines=text('opponent').split('\n').map(value=>trim(value,190)).filter(Boolean);
  const opponent=opponentLines[0],competition=trim(text('competition')||opponentLines.slice(1).join(' '),180)||null;
  const date=dateFor(cell('date'),competition);
  if(!date){missingDate++;continue}
  const map=trim(text('map'),40);
  const score=text('score').match(/(\d{1,3})\s*[–—:\-]\s*(\d{1,3})/);
  const kd=text('kd').match(/(\d{1,3})\s*[–—:\-]\s*(\d{1,3})/);
  const kills=kd?+kd[1]:optional(text('kills')),deaths=kd?+kd[2]:optional(text('deaths'));
  if(!opponent||!map||!score||!Number.isInteger(kills)||!Number.isInteger(deaths)){skipped++;continue}
  const link=[...row.querySelectorAll('a[href]')].map(a=>new URL(a.href,location.href)).find(u=>u.origin===url.origin&&/^\/(?:partida|partidas|match|matches)\/[^/]+/.test(u.pathname));
  rows.push({date,opponent,competition,map,won:+score[1],lost:+score[2],kills,deaths,
   adr:optional(text('adr')),kast:optional(text('kast'),true),rating:optional(text('rating')),
   matchRef:link?.pathname.replace(/\/$/,'')||null});
  if(rows.length===50)break;
 }
 const keyed=row=>JSON.stringify(row.matchRef?[row.matchRef,row.map.toLowerCase()]:[row.date,row.opponent.toLowerCase(),row.competition?.toLowerCase()||'',row.map.toLowerCase()]);
 const counts=new Map();
 for(const row of rows){const key=keyed(row);counts.set(key,(counts.get(key)||0)+1)}
 const maps=rows.filter(row=>counts.get(keyed(row))===1);
 skipped+=rows.length-maps.length;
 return {payload:{profileUrl:'https://rushfy.gg/jogador/'+slug,name,role,maps},skipped,missingDate};
}


let scoreboard=null;
function populateScoreForm(){
 const select=$('score-team'),choice=scoreboard.teams[Number(select.value)];
 $('score-name').value=choice?.name||'';
 $('score-opponent').value=scoreboard.teams.find(team=>team!==choice&&team.name)?.name||'';
 $('score-won').value=choice?.won??'';
 $('score-lost').value=choice?.lost??'';
 preview.textContent=(choice?.players.length||0)+' jogadores lidos · confira o mapa e o placar.';
}
$('score-team').onchange=populateScoreForm;
function scoreboardPayload(){
 const section=$('score-preview'),controls=[...section.querySelectorAll('input,select')];
 if(controls.some(control=>!control.reportValidity()))return null;
 const name=$('score-name').value.trim(),opponent=$('score-opponent').value.trim(),date=$('score-date').value,map=$('score-map').value.trim();
 const won=Number($('score-won').value),lost=Number($('score-lost').value);
 const players=scoreboard.teams[Number($('score-team').value)]?.players||[];
 const slug=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100);
 if(!slug||!opponent||!map||!date||!players.length||won+lost<1){status.textContent='Confira o time, o mapa, a data e os rounds antes de enviar.';return null}
 return {profileUrl:'https://rushfy.gg/time/'+slug,name,role:null,maps:[
  {date,opponent,competition:$('score-competition').value.trim()||null,map,won,lost,kills:0,deaths:0,matchRef:scoreboard.reference,players}
 ]};
}

$('capture').onclick=async()=>{
 send.disabled=true;capture=null;scoreboard=null;preview.hidden=true;$('score-preview').hidden=true;status.textContent='Lendo a página…';
 try{
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  let valid=false;
  try{const url=new URL(tab?.url);valid=url.protocol==='https:'&&['rushfy.gg','www.rushfy.gg'].includes(url.hostname)}catch{}
  if(!valid)throw Error('Abra um perfil ou uma partida da Rushfy e clique na extensão.');
  const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:extractProfile,args:[year.value?Number(year.value):null]});

  if(!result)throw Error('Não foi possível ler a página aberta.');
  if(result.scoreboard){
   scoreboard=result.scoreboard;
   $('score-team').replaceChildren(...scoreboard.teams.map((team,i)=>new Option((team.name||'Equipe '+(i+1))+' · '+team.players.length+' jogadores',i)));
   $('score-date').value=scoreboard.date;
   $('score-map').value=scoreboard.map;
   $('score-competition').value='';
   $('score-preview').hidden=false;preview.hidden=false;populateScoreForm();send.disabled=false;
   status.textContent='Placar lido. Escolha o time e confira os dados.';
   return;
  }
  capture=result.payload;
  const count=capture.maps.length;
  status.textContent=count+' '+(count===1?'mapa encontrado.':'mapas encontrados.')+(result.skipped?' '+result.skipped+' linhas incompletas ou ambíguas.':'')+
   (result.missingDate?' '+result.missingDate+' linhas sem data completa. Confira o ano e extraia de novo.':'');
  preview.textContent=count?capture.name+' · '+capture.maps[0].map+' · '+capture.maps[0].date:'Nenhuma linha pode ser enviada.';
  preview.hidden=false;send.disabled=!count;
 }catch(error){status.textContent=error.message||'Falha ao ler a página.'}
};
send.onclick=async()=>{
 if(scoreboard)capture=scoreboardPayload();
 if(!capture?.maps.length)return;
 const code=pairing.value.trim();
 if(!/^[a-f0-9]{32}$/i.test(code)){status.textContent='Cole o código do Tactix para enviar.';pairing.focus();return}
 send.disabled=true;status.textContent='Enviando ao Tactix…';
 try{
  await chrome.storage.session.set({pairing:code});
  const response=await fetch('http://127.0.0.1:14319/rushfy/import',{method:'POST',headers:{Authorization:'Bearer '+code,'Content-Type':'application/json'},body:JSON.stringify(capture),signal:AbortSignal.timeout(8000)});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'O Tactix recusou a captura.');
  status.textContent='Salvo no Tactix: '+data.added+' novo(s), '+data.updated+' atualizado(s).';
 }catch(error){
  status.textContent=error instanceof TypeError?'Abra o Tactix e confira o pareamento.':error.message||'Falha ao enviar.';
 }finally{send.disabled=false}
};


