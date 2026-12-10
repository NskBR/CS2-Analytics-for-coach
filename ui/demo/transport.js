const dev=location.hostname==='127.0.0.1'&&location.port==='1428';
let connection;

export async function demoFetch(path,options={}){
 if(dev)return fetch(path,options);
 const invoke=window.__TAURI__?.core?.invoke;
 if(!invoke)throw Error('O leitor de demos está disponível no Tactix para Windows.');
 connection??=invoke('demo_connection').catch(error=>{connection=undefined;throw Error(String(error))});
 const {port,token}=await connection;
 const headers=new Headers(options.headers);
 headers.set('X-Tactix-Session',token);
 return fetch('http://127.0.0.1:'+port+path,{...options,headers});
}

const avatars=new Map();
export function loadDemoAvatars(root){
 for(const image of root.querySelectorAll('img[data-demo-avatar]:not([src])')){
  const id=image.dataset.demoAvatar;
  if(!avatars.has(id))avatars.set(id,demoFetch('/__demo-avatar/'+id)
   .then(response=>response.ok?response.blob():null)
   .then(blob=>blob?URL.createObjectURL(blob):null)
   .catch(()=>null));
  void avatars.get(id).then(url=>{
   if(!image.isConnected)return;
   if(url)image.src=url;else image.remove();
  });
 }
}
