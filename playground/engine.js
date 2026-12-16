
// RoboAgentLab · browser adapter. Runs in the private scope of robo-panda.
// We change controller targets only. advance(), observe() and verdict() are upstream.
const webLink = new MessageChannel(), send = data => webLink.port1.postMessage(data);
let activePanel = 'rp-xyz', activeSide = 'left', version = 0, sessionId = 0;
let serial = Promise.resolve(), latestDepth = {}, lastMessage = '', latestPath = [];
const externalPanel = () => !activePanel.startsWith('rp-');
const sides = ['left', 'right'], worldUp = [0, 0, 1], deg2rad = Math.PI / 180;
const directions = {MV_FWD:[1,0,0], MV_BACK:[-1,0,0], MV_LEFT:[0,1,0],
  MV_RIGHT:[0,-1,0], MV_UP:[0,0,1], MV_DOWN:[0,0,-1]};
const vocabulary = [...Object.keys(directions), 'ROTATE_CW','ROTATE_CCW','GRASP','RELEASE'];
const defaultView = {yaw:-5, pitch:-49, distance:1.29};
let overview = {...defaultView};
const clipped = (n,lo,hi) => {
  if(typeof n !== 'number'||!Number.isFinite(n)) throw Error('Expected a finite control value.');
  return clamp(n,lo,hi);
};
const tuple = (xs,max) => {
  if(!Array.isArray(xs)||xs.length!==3) throw Error('Expected three coordinates.');
  return xs.map(x=>clipped(x,-max,max));
};
const slice3 = (s,i)=>Array.from(s.subarray(i*3,i*3+3));
const position = i => slice3(d.site_xpos,i);
const heightAboveTable = 0;
const b64 = array => {
  const bytes = new Uint8Array(array.buffer,array.byteOffset,array.byteLength);
  let result='';
  for(let i=0;i<bytes.length;i+=16384) result+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(result);
};
function goalText(){
  const order = trial.k===0 ? (en?'Base to top: ':'底 → 顶为')+trial.order.map(k=>labels[k]).join(' → ') : '';
  return [objective(trial), order, trial.k<4 ? $('helpText').textContent : ''].filter(Boolean).join(' ');
}
function description(){
  const c=catalog[trial.k];
  return {task:c.id, title:c.title, suite:suites[c.suite], goal:goalText(),
    index:trial.k, judge:judgeVersion, mode, controller:activePanel, side:activeSide,
    moves:stats.moves, tick, version, sessionId, message:lastMessage};
}

// This data travels only with the final verdict. It never drives the arms.
function sampleLift(contacts){
  const body=stats.props[0], j=items[0].v, v=d.qvel;
  stats.liftSample={
    contacts, handles:catalog[trial.k].type==='dual'?stats.handleMask:null,
    height:body.z, upright:body.upright, resting:!!body.rest.length,
    speed:Math.hypot(v[j],v[j+1],v[j+2]), spin:Math.hypot(v[j+3],v[j+4],v[j+5]),
    consecutive:stats.hold, time:d.time
  };
}
function catalogInfo(){
  return catalog.map(c=>({id:c.id,title:c.title,group:c.group,suite:suites[c.suite]}));
}

// Use the same geometry for RGB and metric depth. Perspective rays are shared by
// pixel tools and the point-cloud UIs. All sensor values belong to one revision.
const captures=new Map();
let depthMaterial;
function captureTarget(w,h){
  const key=w+'x'+h;
  if(!captures.has(key)){
    const out=document.createElement('canvas');out.width=w;out.height=h;
    const ctx=out.getContext('2d'), image=ctx.createImageData(w,h);
    const rgb=new T.WebGLRenderTarget(w,h,{encoding:T.sRGBEncoding});
    const depth=new T.WebGLRenderTarget(w,h);
    const bytes=new Uint8Array(w*h*4);
    captures.set(key,{out,ctx,image,rgb,depth,bytes});
  }
  return captures.get(key);
}
function cameraFor(name){
  const isWrist=name==='left'||name==='right';
  const w=isWrist?384:720, h=isWrist?256:480;
  const cam=new T.PerspectiveCamera(isWrist?72:39,w/h,.002,5);
  if(isWrist){
    const i=sides.indexOf(name), o=vec(...position(i));
    // Mount above the fingertips, looking down at a slight angle to avoid
    // seeing the inside of the palm. Z is up in the workcell.
    cam.position.copy(o).add(vec(.054,0,.048));
    cam.up.set(-1,0,0);cam.lookAt(o.clone().add(vec(0,0,-.019)));
  } else {
    const view = name==='back' ? {yaw:154,pitch:-45,distance:.96} : overview;
    const yaw=view.yaw*deg2rad, pitch=-view.pitch*deg2rad;
    const center=vec(.030,0,.176);
    const dir=vec(Math.cos(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch));
    cam.position.copy(center).addScaledVector(dir,view.distance);
    cam.up.set(...worldUp);cam.lookAt(center);
  }
  cam.updateMatrixWorld();
  const v=cam.matrixWorld.elements;
  const camera={origin:cam.position.toArray(),right:v.slice(0,3),up:v.slice(4,7),
    forward:v.slice(8,11).map(n=>-n),focal:h/(2*Math.tan(cam.fov*deg2rad*.5)),width:w,height:h};
  return {w,h,cam,camera};
}
function capture(name,withDepth=false,cloud=false){
  const {w,h,cam:c,camera}=cameraFor(name);
  const {out,ctx,image,rgb,depth,bytes}=captureTarget(w,h);
  const previous=renderer.getRenderTarget(),background=scene.background,override=scene.overrideMaterial;
  const read=target=>{
    renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,c);
    renderer.readRenderTargetPixels(target,0,0,w,h,bytes);
  };
  try{
    read(rgb);
    for(let y=0;y<h;y++)image.data.set(bytes.subarray((h-y-1)*w*4,(h-y)*w*4),y*w*4);
    ctx.putImageData(image,0,0);
    const frame={width:w,height:h,camera,rgb:out.toDataURL('image/jpeg',.9)};
    if(withDepth){
      depthMaterial ||= new T.ShaderMaterial({
        vertexShader:'varying float z; void main(){vec4 v=modelViewMatrix*vec4(position,1.); z=-v.z; gl_Position=projectionMatrix*v;}',
        fragmentShader:'varying float z; void main(){float n=floor(z*10000.+.5); gl_FragColor=vec4(mod(n,256.),floor(n/256.),0.,255.)/255.;}',
        toneMapped:false,side:T.DoubleSide
      });
      scene.overrideMaterial=depthMaterial;scene.background=new T.Color(0);
      read(depth);
      const full=new Float32Array(w*h);
      const sparse=cloud?new Uint16Array(Math.ceil(w/3)*Math.ceil(h/3)):null;
      let n=0;
      for(let y=0;y<h;y++){
        let b=(h-1-y)*w*4;
        for(let x=0;x<w;x++,b+=4){
          const z=(bytes[b]+bytes[b+1]*256)/10000;
          full[y*w+x]=z;
          if(cloud&&y%3===0&&x%3===0)sparse[n++]=Math.round(z*1000);
        }
      }
      latestDepth[name]={camera,full};
      if(sparse)frame.depth=b64(sparse);
    }
    return frame;
  } finally {
    scene.overrideMaterial=override;scene.background=background;renderer.setRenderTarget(previous);
  }
}
function touchReadings(){
  const pads=fingerIds.map(()=>({force:0,contacts:[]}));
  const all=d.contact, forces=d.efc_force, bodies=m.geom_bodyid;
  try{
    for(let j=0;j<d.ncon;j++){
      const hit=all.get(j);
      try{
        const row=hit.efc_address;
        if(row<0||forces[row]<=1e-6)continue;
        for(const body of [bodies[hit.geom1],bodies[hit.geom2]]){
          const i=fingerIds.indexOf(body);
          if(i<0)continue;
          const p=hit.pos, origin=slice3(d.xpos,body), R=d.xmat;
          const local=k=>origin.reduce((a,n,l)=>a+(p[l]-n)*R[body*9+l*3+k],0);
          const u=clamp(.5+local(0)/.024,0,1), v=clamp(1-(local(2)-.032)/.026,0,1);
          pads[i].force+=forces[row];pads[i].contacts.push({u,v,force:forces[row]});
        }
      } finally {hit.delete()}
    }
  } finally {all.delete()}
  return pads;
}
function readings(i,pads){
  const joint=m.body_jntadr[fingerIds[2*i]];
  const gap=[joint,joint+1].reduce((n,j)=>n+d.qpos[m.jnt_qposadr[j]],0);
  const q=[], ranges=[];
  for(let j=joint-7;j<joint;j++){
    q.push(d.qpos[m.jnt_qposadr[j]]);
    ranges.push([m.jnt_range[2*j],m.jnt_range[2*j+1]]);
  }
  const basis=[0,1,2].map(r=>slice3(d.site_xmat,3*i+r));
  return {xyz:position(i),basis,opening:clamp(gap/.08,0,1),targetOpening:1-arms[i].grip,
    q,ranges,pads:pads.slice(i*2,i*2+2)};
}
function objectPositions(){
  const entries=items.map((b,i)=>[b.kind+'_'+(i+1),slice3(d.xpos,b.id)]);
  return Object.fromEntries(entries);
}
function observePanel(){
  const cloud=['via','arc'].includes(activePanel);
  const pixels=['ui','butler','tidy','rpent','urai','moss'].includes(activePanel);
  latestDepth={};
  render();
  const head=capture('head',pixels||cloud,cloud);
  const wrist=sides.map(name=>capture(name,cloud||activePanel==='ui',cloud));
  const images={left:wrist[0].rgb,right:wrist[1].rgb,wrist:wrist[sides.indexOf(activeSide)].rgb};
  const views=cloud?{left:wrist[0],right:wrist[1],back:capture('back',true,true)}:{};
  const pads=touchReadings();
  return {...head,images,views,view:{...overview},viewDefault:defaultView,table:heightAboveTable,
    arms:{left:readings(0,pads),right:readings(1,pads)},step:stats.moves,
    reward:null,ended:mode==='done',success:null,engine:'MuJoCo 3.3.8',
    objects:objectPositions(),message:lastMessage,last:latestPath,
    controls:{grip:true,rotation:true,joints:false}};
}
function payload(request={}){
  const c=catalog[trial.k];
  const profile={id:'rp-'+c.id, task:c.title, label:c.title, robot:'Dual Franka Panda',
    work:'robo-panda', driver:'robo-panda'};
  return {side:activeSide,panel:activePanel,goal:goalText(),attached:false,
    applied:request.action,panelState:request.panelState,
    state:{id:String(sessionId),version,profile,vocabulary,seed:'standard',frame:observePanel()}};
}

// All panels drive the same end-effector controller. There is no scene writer.
function targetFor(i,cmd){
  const a=arms[i], goal=a.goal.slice();
  if(cmd.xyz)goal.splice(0,3,...tuple(cmd.xyz,4));
  if(cmd.mm)tuple(cmd.mm,150).forEach((v,j)=>goal[j]+=v/1000);
  if(cmd.deg)tuple(cmd.deg,28).reverse().forEach((v,j)=>goal[3+j]+=v*deg2rad);
  const bounds=[...workspaceBounds,...angles.map(v=>[-v,v])];
  for(let j=0;j<6;j++){
    const n=clipped(goal[j],...bounds[j]);
    if(n!==goal[j])lastMessage=en?'Target limited to workspace.':'目标已限制在工作区内。';
    goal[j]=n;
  }
  return {goal,grip:cmd.opening===undefined?a.grip:1-clipped(cmd.opening,0,1)};
}
const nowArms=()=>Object.fromEntries(sides.map((s,i)=>[s,position(i)]));
async function moveTogether(commands){
  const targets=commands.map(cmd=>targetFor(cmd.i,cmd));
  let duration=0;
  for(let j=0;j<commands.length;j++){
    const a=arms[commands[j].i],b=targets[j];
    const diff=b.goal.map((n,k)=>Math.abs(n-a.now[k]));
    duration=Math.max(duration,Math.hypot(...diff.slice(0,3))/.00051,
      Math.max(...diff.slice(3))/.0024,Math.abs(b.grip-a.grip)*92);
    a.goal=b.goal;a.grip=b.grip;
  }
  countMove();bars();
  const stop=tick+Math.ceil(duration)+112;
  const animate=!['via','arc','ui'].includes(activePanel);
  let lastPaint=performance.now(), previousTick=tick, previousTime=lastPaint;
  while(tick<stop){
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(mode!=='live')throw Error('This attempt is no longer active.');
    // On slower displays the native rendering loop caps work at 28 physics
    // ticks. Recover elapsed time, bounded to avoid starving the controls.
    const now=performance.now();
    const through=Math.min(stop,previousTick+Math.min(140,Math.floor((now-previousTime)/2)));
    while(tick<through)advance();
    previousTick=tick;previousTime=now;
    if(animate && now-lastPaint>185 && stop-tick>36){
      render();
      send({kind:'motion',rgb:capture('head').rgb});
      lastPaint=performance.now();
    }
  }
  latestPath.push({step:stats.moves,arms:nowArms()});
}
function units(action){
  const amount=clipped(action.mm??20,1,100), turn=clipped(action.degrees??10,1,28);
  const sequences=sides.map(s=>{
    const value=action[s]??(s===action.arm?action.unit:null);
    return value==null?[]:Array.isArray(value)?value:[value];
  });
  const length=Math.max(...sequences.map(xs=>xs.length));
  if(length<1||length>64)throw Error('Queue 1–64 actions.');
  return Array.from({length},(_,n)=>sequences.flatMap((xs,i)=>{
    const u=xs[n]??'STILL';
    if(u==='STILL')return [];
    if(!vocabulary.includes(u))throw Error('Unsupported motion: '+u);
    if(Object.hasOwn(directions,u))return [{i,mm:directions[u].map(v=>amount*v)}];
    if(u.startsWith('ROTATE'))return [{i,deg:[0,0,u==='ROTATE_CW'?turn:-turn]}];
    return [{i,opening:Number(u==='RELEASE')}];
  })).filter(row=>row.length);
}
function skill(i,a){
  const amount=clipped(a.mm??60,1,180)/1000;
  const [x,y,z]=position(i);
  const at=(xyz,opening)=>({i,xyz,opening});
  if(a.name==='open'||a.name==='close')return [{i,opening:Number(a.name==='open')}];
  if(a.name==='lift'||a.name==='descend')return [at([x,y,z+(a.name==='lift'?amount:-amount)])];
  const objects=objectPositions();
  if(!Object.hasOwn(objects,a.object))throw Error('Choose a visible object first.');
  const [u,v,w]=objects[a.object];
  const over=[u,v,w+Math.max(.08,amount)];
  switch(a.name){
    case 'approach': return [at([u,v,w+amount])];
    case 'align': return [at([u,v,z])];
    case 'lower': return [at([u,v,w])];
    case 'pick': return [{i,opening:1},at(over,1),at([u,v,w+.035],1),
      at([u,v,w],1),at([u,v,w],0),at([u,v,w+amount/2],0),at([u,v,w+amount],0)];
    default: throw Error('Unsupported skill.');
  }
}
function pixel(action){
  const {camera:c,full}=latestDepth.head;
  const [x,y]=action.uv;
  const u=Math.floor(clipped(x,0,.99999)*c.width), v=Math.floor(clipped(y,0,.99999)*c.height);
  const z=full[v*c.width+u];
  if(!(z>0&&z<overview.distance*2.6))throw Error('Choose a point on the table.');
  const p=c.origin.map((n,j)=>n+z*(c.forward[j]+((u-c.width/2)*c.right[j]+(c.height/2-v)*c.up[j])/c.focal));
  p[2]+=clipped(action.lift??60,-40,350)/1000;
  return p;
}
async function dispatch(a){
  latestPath=[];lastMessage='';
  const i=sides.indexOf(a.arm||activeSide);
  if(i<0)throw Error('Select the left or right arm.');
  if(a.type==='view'){
    overview={yaw:clipped(a.yaw,-360,360),pitch:clipped(a.pitch,-89,-6),distance:clipped(a.distance,.24,2.6)};
  } else if(a.type==='gumi'){
    for(const commands of units(a))await moveTogether(commands);
  } else if(a.type==='paired'){
    await moveTogether(sides.map((side,i)=>({i,xyz:a[side].xyz,opening:a[side].opening})));
  } else if(a.type==='skill'){
    for(const cmd of skill(i,a))await moveTogether([cmd]);
  } else if(['grip','jog','waypoint','pixel'].includes(a.type)){
    const xyz=a.type==='pixel'?pixel(a):a.xyz;
    await moveTogether([{i,xyz,mm:a.mm,opening:a.opening,deg:a.deg}]);
  } else if(a.type==='end'){
    send({kind:'review'});
  } else throw Error('Unsupported input for the Panda controller.');
  version++;
}

// Only the host of this frame receives the port. No network or hardware channel.
function configure(panel,arm){
  activePanel=panel;
  activeSide=sides.includes(arm)?arm:'left';
  latestPath=[];lastMessage='';version++;
  if(!externalPanel()){
    const xyz=activePanel==='rp-xyz';
    panelMode=xyz?'xyz':'drag';syncPanel();selectArm(sides.indexOf(activeSide));
    resizeScene();render();
  }
}
function startNew(task){
  const k=taskIds.indexOf(task);
  if(k<0)throw Error('Unknown practice task.');
  ++runId;
  mode='setup';drag=null;side=0;fine=false;view=0;
  if($('judge').open)$('judge').close();
  prepare(makeTrial(k,1,false));config();run(true);
  overview={...defaultView};sessionId++;
}
async function handle(request){
  const {kind,panel,arm}=request;
  if(kind==='start'||kind==='reset')startNew(request.task);
  if(mode!=='live')throw Error('Start a fresh practice run.');
  if(['switch','start','reset'].includes(kind)){
    if(drag)throw Error('Release the pointer before switching interfaces.');
    configure(panel,arm);
    // Compiling the new scene can take several frames. A fixed timer can
    // expire while the compositor still shows the preceding task.
    // The host's foreground-only deadline handles a stalled or hidden tab.
    if(!externalPanel()){
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }
    send({kind:'mounted',status:description(),data:externalPanel()?payload():null});
  } else if(kind==='finish'){
    if(drag)throw Error('Finish dragging before submitting.');
    const result=verdict(), record=save(result);
    mode='done';++runId;
    send({kind:'result',status:description(),result:{...result,moves:record.moves,
      seconds:record.seconds,lifts:stats.lifts,losses:stats.losses,judgeVersion,
      ...(stats.liftSample&&!stats.bad?{liftCheck:stats.liftSample}:{})}});
  } else if(kind==='action'){
    if(request.version!==version)throw Error('View changed. Try again with the latest image.');
    await dispatch(request.action);
    send({kind:'frame',status:description(),data:payload(request)});
  } else if(kind==='sensor'){
    const name=({left_wrist:'left',right_wrist:'right',wrist:activeSide})[request.sensor]||'head';
    const image=latestDepth[name];
    if(request.version!==version||!image)throw Error('Choose a point on the current view.');
    send({kind:'sensor',data:{sensor:{...image.camera,depth:b64(image.full)}}});
  } else if(kind==='help') $('instructions').click();
}
function reportFailure(error){
  failed(error);
  send({kind:'fatal',message:$('info').textContent});
}
webLink.port1.onmessage=e=>{
  serial=serial.then(()=>handle(e.data)).catch(error=>{
    const message=String(error.message||error);
    if(mode==='error')send({kind:'fatal',message});
    else send({kind:'error',message});
  });
};
if(parent!==window){
  parent.postMessage({kind:'roboui-engine'},'*',[webLink.port2]);
  main().then(()=>{
    if(mode!=='live')throw Error($('info').textContent||'Unable to start practice.');
    ++sessionId;
    send({kind:'ready',status:description(),catalog:catalogInfo()});
    let last='';
    setInterval(()=>{
      if(mode==='error'&&last!=='error'){send({kind:'fatal',message:$('info').textContent});last='error'}
      if(mode!=='live'||externalPanel())return;
      activeSide=sides[side];
      const key=[activeSide,stats.moves,sessionId].join(':');
      if(last!==key){last=key;send({kind:'native',status:description()})}
    },160);
  }).catch(reportFailure);
} else {
  location.replace('./'+location.search);
}
