
// RoboAgentLab · browser adapter. Runs in the private scope of robo-panda.
// We change controller targets only. advance(), observe() and verdict() are upstream.
let activePanel = 'rp-xyz', activeSide = 'left', version = 0, sessionId = 0;
const externalPanel = () => !activePanel.startsWith('rp-');
const sides = ['left', 'right'], worldUp = [0, 0, 1], deg2rad = Math.PI / 180;
const vocabulary = [...Object.keys(directions), 'ROTATE_CW','ROTATE_CCW','GRASP','RELEASE'];
const defaultView = {yaw:-5, pitch:-49, distance:1.29};
let overview = {...defaultView};
const position = i => slice3(d.site_xpos,i);
const heightAboveTable = 0;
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
function timelineDriver(i){
  let previousTick=tick;
  return {
    dt:m.opt.timestep,gripper:true,continuous:true,ended:()=>mode!=='live',sync:render,
    // Account for the upstream animation loop's own advances. Apply the
    // same bounded catch-up as moveTogether on displays below 18 fps.
    catchUp(ms,complete){
      const through=previousTick+Math.min(140,Math.floor(Math.max(0,ms)/2));
      while(tick<through && !complete())advance();
      previousTick=tick;
    },
    write(point){
      const target=targetFor(i,point);
      arms[i].goal=target.goal;arms[i].grip=target.grip;
      if(point.first){countMove();bars()}
    },
    finish(){}
  };
}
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
  // Give an upward, closed-hand motion enough simulation time to settle
  // before returning control. The referee requires 25 samples at 50 Hz.
  // Use a fixed interval regardless of contact, score or rendering speed.
  const raised=catalog[trial.k].holding&&commands.some(({i},j)=>
    targets[j].grip>.5&&targets[j].goal[2]>arms[i].now[2]+.0005);
  const stop=tick+Math.ceil(duration)+(raised?360:112);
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
      ...(stats.inputs?{inputs:stats.inputs}:{}),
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
  if(e.data.kind==='timeline'){timedControl(e.data);return}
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
