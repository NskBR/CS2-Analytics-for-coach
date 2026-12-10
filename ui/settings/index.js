
(() => {
 const categories=[['interface','Interface','settings'],['layout','Layout','layout-dashboard'],['data','Dados locais','box'],['integration','Integração','upload'],['updates','Atualização','upload'],['about','Sobre','shield']];
 const browsers={chromium:['Chrome e derivados','Chrome, Edge, Brave e outros navegadores Chromium'],firefox:['Firefox','Distribuição via extensão assinada']};
 const help={
  interface:'Ajusta a apresentação e o período inicial do Dashboard.',
  layout:'Personaliza a posição da sidebar e a densidade do Dashboard.',
  data:'Mostra onde os registros ficam e abre o histórico de importação.',
  integration:'Abre o assistente e mostra a disponibilidade da extensão.',
  updates:'Consulta novas versões e mostra as notas de cada release.',
  about:'Mostra a versão e os componentes do aplicativo.'
 };
 const safeLoad=()=>{try{return JSON.parse(localStorage.getItem('cs2-display-v1')||'{}')||{}}catch{return {}}};
 let prefs=safeLoad(),tab='interface',browser='chromium',step=1;
 const native=window.__TAURI__?.core;
 const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 let version='',installed=false,report=null,history=[],checking=false,installing=false,checked=false,updateStatus='',displayedHistory=null;
 let bundledHistory=[],currentNotesOpen=false;
 function notifyUpdates(){
  const panel=document.getElementById('tactix-updates');
  if(panel){
   const historyList=panel.querySelector('.update-history');
   const open=new Set([...panel.querySelectorAll('details[open]')].map(row=>row.dataset.version));
   const fresh=document.createElement('div');
   fresh.innerHTML=updateMarkup();
   const current=panel.querySelector('.update-current');
   if(current&&current.outerHTML!==fresh.firstElementChild.outerHTML){
    const active=document.activeElement;
    const focused=active?.hasAttribute('data-update-check')?'[data-update-check]':
     active?.hasAttribute('data-update-install')?'[data-update-install]':
     active?.hasAttribute('data-current-notes')?'[data-current-notes]':null;
    current.replaceWith(fresh.firstElementChild);
    if(focused)panel.querySelector(focused)?.focus({preventScroll:true});
   }else fresh.firstElementChild.remove();
   if(!historyList||displayedHistory!==JSON.stringify(history)){
    const replacement=fresh.querySelector('.update-history');
    if(replacement){
     replacement.querySelectorAll('details').forEach(row=>row.open=open.has(row.dataset.version));
     if(historyList)historyList.replaceWith(replacement);
     else panel.append(replacement);
    }
   }
   displayedHistory=JSON.stringify(history);
  }
  document.documentElement.toggleAttribute('data-update-available',Boolean(report?.available));
 }
 async function checkUpdates(manual=false){
  if(!native||checking||installing)return;
  checking=true;if(manual){updateStatus='Consultando a release…';notifyUpdates()}
  try{
   report=await native.invoke('check_update');
   version=report.current;history=report.history;checked=true;
   updateStatus=report.available?'Versão '+report.latest+' disponível.':'Você está na versão mais recente.';
  }catch(error){updateStatus=String(error)}
  finally{checking=false;notifyUpdates()}
 }
 async function installUpdate(){
  if(!installed||!report?.available||checking||installing)return;
  installing=true;updateStatus='Baixando e verificando o instalador…';notifyUpdates();
  try{await native.invoke('install_update',{version:report.latest})}
  catch(error){updateStatus=String(error);installing=false;notifyUpdates()}
 }
 function updateMarkup(){
  const release=history.find(entry=>entry.version===version)||bundledHistory.find(entry=>entry.version===version);
  const notesList=entry=>'<ul>'+entry.notes.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul>';
  return '<div class="update-current"><div class="update-heading"><div><h2>Versão '+esc(version||'—')+'</h2><p>Consulta a cada 10 segundos. O download começa ao clicar em Atualizar.</p>'+
   (release?'<button class="work-action update-notes-button" type="button" data-current-notes aria-controls="tactix-current-notes" aria-expanded="'+currentNotesOpen+'">Notas desta versão</button>':'')+'</div>'+
   '<div class="update-actions"><button class="work-action" type="button" data-update-check '+(!native||checking||installing?'disabled':'')+'>Verificar atualização</button>'+
   (installed&&report?.available?'<button type="button" class="work-action" data-update-install '+(checking||installing?'disabled':'')+'>Atualizar</button>':'')+'</div></div>'+
   (release?'<div id="tactix-current-notes" '+(currentNotesOpen?'':'hidden')+'>'+notesList(release)+'</div>':'')+
   '<p class="update-status" role="status">'+esc(updateStatus||(!native?'Consulta disponível no aplicativo desktop.':checked?'':'Aguardando consulta.'))+'</p></div>'+
   '<section class="update-history"><h3>Histórico de atualizações</h3>'+history.map(entry=>
    '<details data-version="'+esc(entry.version)+'"><summary><strong>Versão '+esc(entry.version)+'</strong><time datetime="'+esc(entry.date)+'">'+esc(entry.date.split('-').reverse().join('/'))+'</time></summary>'+
    notesList(entry)+'</details>').join('')+'</section>';
 }

 fetch('settings/release-history.json').then(response=>response.ok?response.json():[]).then(entries=>{
  bundledHistory=entries;
  if(!history.length)history=entries;
  if(!version)version=entries[0]?.version||'';
  notifyUpdates();
 }).catch(()=>{});
 if(native){
  native.invoke('update_version').then(([current,canInstall])=>{version=current;installed=canInstall;notifyUpdates()}).catch(()=>{});
  window.__TAURI__?.event?.listen('tactix-update-progress',({payload})=>{
   const status=document.querySelector('#tactix-updates .update-status');
   updateStatus='Baixando atualização · '+payload+'%';
   if(status)status.textContent=updateStatus;
  }).catch(()=>{});
  setTimeout(checkUpdates,1000);
  setInterval(checkUpdates,10000);
 }
 document.addEventListener('click',event=>{
  if(event.target.closest('[data-current-notes]')){currentNotesOpen=!currentNotesOpen;notifyUpdates()}
  if(event.target.closest('[data-update-check]'))void checkUpdates(true);
  if(event.target.closest('[data-update-install]'))void installUpdate();
 });
 const formatCount=n=>new Intl.NumberFormat('pt-BR').format(n);
 function setPreference(key,value){
   const next={...prefs,[key]:value};
   try{localStorage.setItem('cs2-display-v1',JSON.stringify(next));prefs=next;return true}catch{return false}
 }
 function definition(rows){return '<dl class="settings-facts">'+rows.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>'}
 function render(context){
   const {icon,localCount,mode}=context;
   const navigation='<div class="settings-tabs" role="tablist" aria-label="Categorias de configurações">'+categories.map(([id,label,symbol])=>'<button id="settings-tab-'+id+'" type="button" role="tab" data-settings-tab="'+id+'" data-help="'+help[id]+'" aria-selected="'+(id===tab)+'" aria-controls="settings-content" tabindex="'+(id===tab?0:-1)+'">'+icon(symbol)+'<span>'+label+'</span></button>').join('')+'</div>';
   let content;
   if(tab==='interface'){
    const duration=[['90','Últimos 90 dias'],['30','Últimos 30 dias'],['0','Todo o período']].map(([value,label])=>'<option value="'+value+'" '+(period()===value?'selected':'')+'>'+label+'</option>').join('');
    content='<section class="settings-section"><h2>Aparência e navegação</h2><label class="setting-row"><span><strong>Animações e inércia</strong><small>Anima ícones, transições e a rolagem com a roda do mouse.</small></span><span class="task"><input role="switch" type="checkbox" id="settings-motion" '+(motion()?'checked':'')+'></span></label><label class="setting-row" for="settings-period"><span><strong>Período inicial</strong><small>Recorte aplicado ao abrir o Dashboard.</small></span><select id="settings-period" aria-label="Período inicial">'+duration+'</select></label></section>';

   }else if(tab==='layout'){
    const layout=getLayout();
    const choice=(id,label,note,value,options)=>'<label class="setting-row" for="'+id+'"><span><strong>'+label+'</strong><small>'+note+'</small></span><select id="'+id+'" aria-label="'+label+'">'+options.map(([key,text])=>'<option value="'+key+'" '+(value===key?'selected':'')+'>'+text+'</option>').join('')+'</select></label>';
    content='<section class="settings-section"><h2>Área de trabalho</h2>'+
     choice('settings-sidebar-side','Posição da sidebar','Escolha a borda da janela para a barra recolhida.',layout.side,[['left','Esquerda'],['right','Direita']])+
     choice('settings-sidebar-align','Alinhamento dos ícones','Mantém os atalhos no centro ou no topo da barra.',layout.align,[['center','Centro'],['top','Topo']])+
     choice('settings-density','Densidade do Dashboard','Ajusta o espaçamento entre indicadores, gráficos e linhas da tabela.',layout.density,[['standard','Padrão'],['compact','Compacta']])+'</section>';
   }else if(tab==='data'){
    content='<section class="settings-section"><h2>Armazenamento</h2>'+definition([['Registros locais',formatCount(localCount)],['Local','Perfil local do WebView2']])+'</section>';
   }else if(tab==='integration'){
    content='<section class="settings-section"><h2>Extensão para navegador</h2>'+definition([['Captura Rushfy','Extensão para navegadores Chromium'],['Outras partidas','Registro manual pelo aplicativo']])+'<button class="primary setting-action" data-open-extension>Abrir assistente</button></section>';
   }else if(tab==='updates'){
    content='<section id="tactix-updates" class="settings-section">'+updateMarkup()+'</section>';
   }else{
    content='<section class="settings-section"><h2>Tactix</h2><p class="settings-description">Análise de desempenho de equipe e jogadores de Counter-Strike 2.</p>'+definition([['Versão',esc(version||'—')],['Ambiente',mode],['Plataforma','Windows · Tauri / WebView2'],['Idioma da interface','Português do Brasil']])+'</section>';
   }
   return '<div class="settings-workspace">'+navigation+'<div id="settings-content" role="tabpanel" aria-labelledby="settings-tab-'+tab+'">'+content+'</div></div>';
 }
 function selectTab(id){if(!categories.some(([key])=>key===id))return false;tab=id;return true}
 function tabForKey(key){
   const i=categories.findIndex(([id])=>id===tab);
   const next=({Home:0,End:categories.length-1,ArrowRight:(i+1)%categories.length,ArrowLeft:(i+categories.length-1)%categories.length})[key];
   return categories[next]?.[0];
 }
 function begin(){step=1}
 function chooseBrowser(id){if(Object.hasOwn(browsers,id))browser=id}
 function changeStep(value){if(value===1||value===2)step=value}
 function wizard(){
   const stepHeading=step===1?'Escolha seu navegador':'Pareamento com o Tactix';
   const progress='<div class="extension-progress"><span>Etapa '+step+' de 2</span><progress value="'+step+'" max="2" aria-label="Etapa do assistente"></progress></div>';
   let detail,actions;
   if(step===1){
    detail='<p class="extension-intro">Escolha o navegador que você usa para consultar partidas.</p><div class="extension-browsers" role="group" aria-label="Navegadores">'+Object.entries(browsers).map(([id,[name,note]])=>'<button type="button" data-browser-choice="'+id+'" aria-pressed="'+(browser===id)+'"><strong>'+name+'</strong><small>'+note+'</small></button>').join('')+'</div>';
    actions='<button type="button" class="primary" data-extension-step="2">Continuar</button>';
   }else{
    detail=browser==='chromium'?'<p class="extension-intro">Abra a página de extensões do navegador e ative o <strong>Modo do desenvolvedor</strong>.</p><div class="rushfy-browser-addresses"><button type="button" data-extension-address="chrome://extensions">Copiar endereço Chrome</button><button type="button" data-extension-address="edge://extensions">Copiar endereço Edge</button></div><div class="rushfy-install"><button type="button" id="rushfy-drag-folder" data-help="Segure o botão esquerdo e arraste a pasta para a página de extensões.">Arrastar extensão para o navegador</button><button type="button" id="rushfy-open-folder">Abrir pasta</button></div><p class="extension-intro">Se preferir, use <strong>Carregar sem compactação</strong> e selecione a pasta. Depois abra um perfil público da Rushfy e cole o código na extensão.</p><small id="rushfy-install-status" role="status"></small><label for="rushfy-pair-code">Código de pareamento</label><div class="rushfy-pair"><input id="rushfy-pair-code" readonly autocomplete="off" aria-label="Código de pareamento"><button type="button" id="rushfy-copy-code" disabled>Copiar código</button></div><small id="rushfy-pair-status" role="status">Carregando código…</small>':'<p class="extension-intro">A extensão de captura é compatível com navegadores Chromium. Para capturar dados da Rushfy, abra o Chrome, Edge ou outro navegador Chromium.</p>';
    actions='<button type="button" data-extension-step="1">Voltar</button>';
   }
   return progress+'<h3>'+stepHeading+'</h3>'+detail+'<div class="extension-actions">'+actions+'</div>';
 }
 function period(){return ['90','30','0'].includes(prefs.period)?prefs.period:'90'}
 function motion(){return prefs.motion!==false}
 function getLayout(){return {side:prefs.side==='right'?'right':'left',align:prefs.align==='top'?'top':'center',density:prefs.density==='compact'?'compact':'standard'}}
 window.cs2Settings={render,selectTab,tabForKey,begin,chooseBrowser,changeStep,wizard,period,motion,getLayout,setPreference};
 window.dispatchEvent(new Event('cs2-settings-ready'));
})();

