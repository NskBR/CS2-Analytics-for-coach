export function annotationTools(canvas, host, redraw) {
 const toolbar=document.createElement('div');
 toolbar.className='replay-ink';
 toolbar.innerHTML='<fieldset aria-label="Anotações no radar"><label>Forma<select aria-keyshortcuts="1 2 3"><option value="free">Traço livre</option><option value="circle">Círculo</option><option value="square">Quadrado</option></select></label><label>Cor<input type="color" value="#ffc873" aria-keyshortcuts="C"></label><label>Espessura<input type="range" min="1" max="10" value="3"></label><label class="ink-auto"><input type="checkbox" checked> Corrigir formas</label><button type="button" data-undo title="Desfazer (Ctrl+Z)" aria-keyshortcuts="Control+Z">Desfazer</button><button type="button" data-erase title="Limpar (Shift+Delete)" aria-keyshortcuts="Shift+Delete">Limpar</button></fieldset>'+
  '<ul class="ink-shortcuts" aria-label="Atalhos de desenho">'+
  '<li><kbd>1</kbd> Traço · <kbd>2</kbd> Círculo · <kbd>3</kbd> Quadrado</li>'+
  '<li><kbd>C</kbd> Cor · <kbd>− / +</kbd> Espessura</li>'+
  '<li><kbd>Ctrl+Z</kbd> Desfazer</li>'+
  '<li><kbd>Shift+Delete</kbd> Limpar</li></ul>';
 host.append(toolbar);
 const settings=toolbar.querySelector('fieldset');
 const [color,width,auto]=settings.querySelectorAll('input');
 const shape=settings.querySelector('select');
 const strokes=[];
 let active=null, transform=null;
 const point=event=>{
  const bounds=canvas.getBoundingClientRect();
  return [(event.clientX-bounds.left-transform.left)/transform.scale,(event.clientY-bounds.top-transform.top)/transform.scale];
 };
 function reset(){strokes.length=0;active=null}
 function enabled(value){
  toolbar.hidden=!value;
  canvas.classList.toggle('ink-mode',value);
  if(!value)reset();
 }
 function undo(){
  const removed=strokes.pop(),previous=strokes.at(-1);
  if(removed?.previousPoints&&previous){
   previous.kind='free';
   previous.points=removed.previousPoints;
  }
  redraw();
 }
 function erase(){reset();redraw()}
 toolbar.querySelector('[data-undo]').onclick=undo;
 toolbar.querySelector('[data-erase]').onclick=erase;
 function keydown(event){
  if(toolbar.hidden||active||event.altKey||event.metaKey||event.target.isContentEditable||
     event.target.matches('input:not([type=range]),textarea,select'))return false;
  const {key,ctrlKey,shiftKey}=event;
  const tool=['free','circle','square'][Number(key)-1];
  if(ctrlKey){
   if(key.toLowerCase()!=='z'||shiftKey)return false;
   if(!event.repeat)undo();
  }else if(key==='Delete'&&shiftKey)erase();
  else if(tool&&!shiftKey)shape.value=tool;
  else if(key==='+'||key==='=')width.stepUp();
  else if(key==='-')width.stepDown();
  else if(key.toLowerCase()==='c'&&!shiftKey&&!event.repeat){
   color.focus({preventScroll:true});
   color.showPicker?.();
  }else return false;
  event.preventDefault();
  return true;
 }
 function start(event){
  if(toolbar.hidden||event.button!==0||!transform||active)return false;
  active={id:event.pointerId,kind:shape.value,color:color.value,width:Number(width.value),points:[point(event)]};
  canvas.setPointerCapture(event.pointerId);
  return true;
 }
 function move(event){
  if(active?.id!==event.pointerId)return false;
  const next=point(event);
  if(active.kind==='free')active.points.push(next);
  else active.points[1]=next;
  redraw();return true;
 }
 function stop(event,cancel=false){
  if(active?.id!==event.pointerId)return false;
  if(!cancel)move(event);
  const [x,y]=active.points[0];
  const drawn=!cancel&&active.points.some(([a,b])=>Math.hypot(a-x,b-y)*transform.scale>=3);
  if(drawn){
   if(active.kind==='free'&&auto.checked){
    correctShape(active,transform.scale);
    alignCross(strokes.at(-1),active,transform.scale);
   }
   strokes.push(active);
  }
  active=null;redraw();return drawn;
 }
 function paint(ctx,left,top,scale){
  transform={left,top,scale};
  ctx.save();
  ctx.translate(left,top);ctx.scale(scale,scale);
  ctx.lineCap='round';
  for(const {kind,color,width,points} of [...strokes,active].filter(Boolean)){
   const [[x,y],[a,b]=[x,y]]=points;
   ctx.lineJoin=['square','rectangle','polygon'].includes(kind)?'miter':'round';
   ctx.strokeStyle=color;ctx.lineWidth=width/scale;ctx.beginPath();
   if(kind==='circle')ctx.arc(x,y,Math.hypot(a-x,b-y),0,2*Math.PI);
   else if(kind==='square'){
    const size=Math.max(Math.abs(a-x),Math.abs(b-y));
    ctx.rect(x,y,a<x?-size:size,b<y?-size:size);
   }else{
    ctx.moveTo(x,y);
    points.slice(1).forEach(([px,py])=>ctx.lineTo(px,py));
    if(kind==='rectangle'||kind==='polygon')ctx.closePath();
   }
   ctx.stroke();
  }
  ctx.restore();
 }
 enabled(false);
 return {enabled,start,move,stop,paint,reset,keydown};
}

const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b);

function segmentDistance([x,y],[a,b],[c,d]){
 const dx=c-a,dy=d-b;
 const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
 return Math.hypot(x-a-t*dx,y-b-t*dy);
}

function straightSegments(points,tolerance){
 const first=points[0],last=points.at(-1);
 let split=0,error=tolerance;
 for(let i=1;i<points.length-1;i++){
  const offset=segmentDistance(points[i],first,last);
  if(offset>error){error=offset;split=i}
 }
 return split
  ? [...straightSegments(points.slice(0,split+1),tolerance).slice(0,-1),...straightSegments(points.slice(split),tolerance)]
  : [first,last];
}

function resample(points){
 const lengths=[0];
 for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+distance(points[i-1],points[i]));
 const total=lengths.at(-1);
 let edge=1;
 return Array.from({length:97},(_,i)=>{
  const target=total*i/96;
  while(edge<lengths.length-1&&lengths[edge]<target)edge++;
  const t=(target-lengths[edge-1])/(lengths[edge]-lengths[edge-1]||1);
  return points[edge-1].map((v,j)=>v+t*(points[edge][j]-v));
 });
}

function contourCorners(points,tolerance){
 const corners=straightSegments([...points,points[0]],tolerance).slice(0,-1);
 // A stroke can start anywhere along a side, creating one extra vertex.
 const n=corners.length;
 if(n>3&&segmentDistance(corners[0],corners[n-1],corners[1])<=tolerance)corners.shift();
 return corners;
}

function contourErrors(points,corners){
 return points.map(p=>Math.min(...corners.map((corner,i)=>segmentDistance(p,corner,corners[(i+1)%corners.length]))));
}

function correctShape(stroke,scale){
 if(stroke.points.length<5)return;
 const points=resample(stroke.points);
 const span=Math.hypot(
  Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0])),
  Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1]))
 );
 if(span*scale<8||distance(points[0],points.at(-1))>Math.max(3/scale,span*.15))return;
 let polygon=null;
 for(const fraction of [.027,.044,.06,.078]){
  const corners=contourCorners(points,Math.max(1/scale,span*fraction));
  if(corners.length===4&&correctRectangle(stroke,points,corners,scale))return;
  if(corners.length<3||corners.length>8||polygon&&corners.length>=polygon.length)continue;
  const sides=corners.map((p,i)=>distance(p,corners[(i+1)%corners.length]));
  if(Math.min(...sides)<Math.max(4/scale,span*.095))continue;
  const relaxed=corners.length<=4;
  const errors=contourErrors(points,corners);
  const mean=errors.reduce((sum,error)=>sum+error,0)/errors.length;
  if(mean>Math.max(.8/scale,span*(relaxed?.019:.009))||
     Math.max(...errors)>Math.max(1.8/scale,span*(relaxed?.063:.024)))continue;
  polygon=corners;
 }
 if(!polygon||polygon.length>4)correctCircle(stroke,points,scale);
 if(polygon&&stroke.kind==='free'){stroke.kind='polygon';stroke.points=polygon}
}

function correctRectangle(stroke,points,corners,scale){
 const edges=corners.map(([x,y],i)=>[corners[(i+1)%4][0]-x,corners[(i+1)%4][1]-y]);
 const lengths=edges.map(([x,y])=>Math.hypot(x,y));
 if(Math.min(...lengths)*scale<6)return false;
 let winding=0,sumX=0,sumY=0;
 for(const [i,[x,y]] of edges.entries()){
  const [a,b]=edges[(i+1)%4];
  const turn=Math.sign(x*b-y*a);
  if(!turn||(winding&&turn!==winding)||Math.abs(x*a+y*b)>.38*lengths[i]*lengths[(i+1)%4])return false;
  winding=turn;
 }
 for(const [i,[x,y]] of edges.entries()){
  const angle=Math.atan2(y,x)-i*winding*Math.PI/2;
  sumX+=Math.cos(angle)*lengths[i];sumY+=Math.sin(angle)*lengths[i];
 }
 const angle=Math.atan2(sumY,sumX),cos=Math.cos(angle),sin=Math.sin(angle);
 const local=corners.map(([x,y])=>[x*cos+y*sin,-x*sin+y*cos]);
 const xs=local.map(([x])=>x),ys=local.map(([,y])=>y);
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 const aligned=[[left,top],[right,top],[right,bottom],[left,bottom]]
  .map(([x,y])=>[x*cos-y*sin,x*sin+y*cos]);
 const errors=contourErrors(points,aligned);
 const side=Math.min(right-left,bottom-top);
 const error=errors.reduce((sum,value)=>sum+value,0)/errors.length;
 if(error>Math.max(1.8/scale,side*.085)||Math.max(...errors)>Math.max(3/scale,side*.21))return false;
 stroke.kind='rectangle';stroke.points=aligned;
 return true;
}

function correctCircle(stroke,pts,scale){
 const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
 const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 const w=maxX-minX,h=maxY-minY,r=(w+h)/4,x=minX+w/2,y=minY+h/2;
 if(r*scale<4||Math.min(w,h)/Math.max(w,h)<.78)return;
 const first=pts[0],last=pts.at(-1);
 if(Math.hypot(first[0]-last[0],first[1]-last[1])>r*.8)return;
 let sweep=0,travel=0,previous=Math.atan2(first[1]-y,first[0]-x);
 for(const [a,b] of pts.slice(1)){
  const angle=Math.atan2(b-y,a-x);
  const step=Math.atan2(Math.sin(angle-previous),Math.cos(angle-previous));
  sweep+=step;travel+=Math.abs(step);previous=angle;
 }
 const errors=pts.map(([a,b])=>Math.abs(Math.hypot(a-x,b-y)-r));
 const error=errors.reduce((sum,value)=>sum+value,0)/pts.length;
 if(Math.abs(sweep)<5.4||travel>7.4||error>Math.max(r*.085,.8/scale)||
    Math.max(...errors)>Math.max(r*.19,1.5/scale))return;
 // A circle turns gradually. A rounded corner still concentrates the turn.
 const smooth=i=>[0,1].map(axis=>
  (pts[(i+94)%96][axis]+pts[i][axis]+pts[(i+2)%96][axis])/3);
 for(let i=0;i<96;i+=3){
  const [a,b]=smooth((i+90)%96), [c,d]=smooth(i), [e,f]=smooth((i+6)%96);
  const bend=Math.atan2((c-a)*(f-d)-(d-b)*(e-c),(c-a)*(e-c)+(d-b)*(f-d));
  if(Math.abs(bend)>.76+Math.min(.3,1/(r*scale)))return;
 }
 stroke.kind='circle';stroke.points=[[x,y],[x+r,y]];
}

function alignCross(previous,current,scale){
 if(previous?.kind!=='free'||current.kind!=='free'||previous.color!==current.color||previous.width!==current.width)return;
 const [a,b]=[previous.points[0],previous.points.at(-1)], [c,d]=[current.points[0],current.points.at(-1)];
 const first=distance(a,b),second=distance(c,d);
 if(Math.min(first,second)*scale<10||Math.min(first,second)<Math.max(first,second)*.4)return;
 if(previous.points.some(p=>segmentDistance(p,a,b)>Math.max(1.5/scale,first*.08))||
    current.points.some(p=>segmentDistance(p,c,d)>Math.max(1.5/scale,second*.08)))return;
 const x=b[0]-a[0],y=b[1]-a[1],u=d[0]-c[0],v=d[1]-c[1];
 const det=x*v-y*u;
 if(Math.abs(det)<first*second*.6)return;
 const dx=c[0]-a[0],dy=c[1]-a[1];
 const t=(dx*v-dy*u)/det,s=(dx*y-dy*x)/det;
 if(t<.2||t>.8||s<.2||s>.8)return;
 current.previousPoints=previous.points;
 previous.kind=current.kind='line';
 previous.points=[a,b];current.points=[c,d];
}
