// Inside the same opaque sandbox as the original two-arm controller. Pack
// loading happens in the parent. Only the private MessagePort accepts inputs.
let sides=['arm'], activeSide='arm';
const dual=()=>cfg.family==='aloha';
const worldUp=[0,0,1],deg2rad=Math.PI/180,clamp=limit;
let mj,T,sim,world,m,d,cfg,task,renderer,scene,defaultView,overview,fingerIds,vocabulary,armJoints;
let activePanel,sessionId=0,version=0,stats,openingTarget,finished,zh=false;
const tr=(en,cn)=>zh?cn:en;
const position=(i=0)=>dual()?sim.center(i):sim.tcp();
const usesOSC=()=>['lib','geomotion','suite','zoo','compo'].includes(cfg.family);
function objectPositions(){
  if(sim.objects){
    const objects=sim.objects();
    if(dual()&&objects.object){
      const {object,...rest}=objects;
      return {[task.object||'object']:object,...rest};
    }
    return objects;
  }
  if(/^(fetch-reach|mw-reach(-wall)?)$/.test(cfg.id)){
    return activePanel==='moss'?{marker:cfg.target}:{};
  }
  const objects={[task.object||'object']:sim.object()};
  if(activePanel==='moss'&&/^(mw-(pick-place(-wall)?|pick-out-of-hole|shelf-place|basketball|bin-picking)|fetch-pick-place|franka-pick-place)$/.test(cfg.id)){
    objects.goal=cfg.target;
  }
  return objects;
}

async function decompress(bytes){
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return unpackBytes(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function moduleFrom(bytes){
  const url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
  try{return await import(url)}finally{URL.revokeObjectURL(url)}
}
async function setup(req){
  if(sim)throw Error('Already initialized.');
  task=req.task;zh=req.lang==='zh';
  const [runtime,common,local,...parts]=await Promise.all(req.packs.map(decompress));
  for(const part of parts)for(const [key,value] of part){
    if(common.has(key)||local.has(key))throw Error('Duplicate simulator resource.');
    common.set(key,value);
  }
  const [engine,graphics]=await Promise.all([moduleFrom(runtime.get('engine')),moduleFrom(runtime.get('three'))]);
  mj=runtime.has('wasm')?await engine.default({
    wasmBinary:runtime.get('wasm'),locateFile:name=>name
  }):await engine.default();
  T=graphics;
  const expected={'runtime-370':'3.7.0','runtime-390':'3.9.0','runtime-3170':'3.17.0','runtime-410':'4.1.0'}[task.runtime]||'3.3.8';
  if(mj.mj_versionString()!==expected)throw Error('Incorrect physics runtime.');
  sim=installModel(mj,common,local);
  ({m,d,cfg,fingerIds}=sim);
  if(cfg.id!==task.id||cfg.native!==task.native)throw Error('Wrong model for '+task.native);
  if(dual()){
    sides=['left','right'];activeSide='left';
    if(task.arms!==2)throw Error('Expected a pair of ALOHA arms.');
  }else armJoints=bindJoints();
  world=drawWorld(T,sim);
  ({renderer,scene,home:defaultView}=world);
  vocabulary=[...Object.keys(directions),...(cfg.hasGrip?['GRASP','RELEASE']:[])];
  start();
  send({kind:'ready',status:description()});
}
function start(){
  sim.reset();finished=false;sessionId++;
  overview={...defaultView};
  stats={moves:0,steps:0,started:performance.now(),inputs:[]};
  openingTarget=usesOSC()||cfg.family==='fruit'||cfg.family==='contact4'||cfg.family==='nexus'||cfg.family==='lowcost'||cfg.family==='robopal'?sim.gripCommand:['desk','og'].includes(cfg.family)?sim.opening():cfg.hasGrip?Number(sim.opening()>.5):0;
}
// A definition path can be much longer than the control surface, and
// PeRM path names sometimes describe a different preference. Keep native
// identifiers in the result and picker. Name the selected scene here.
function displayTask(){
  if(!task.variant)return task.native;
  const number=String(task.ordinal).padStart(3,'0');
  return [task.subset,number,task.case].filter(Boolean).join(' · ');
}
function description(){
  return {task:cfg.id,title:displayTask(),suite:task.suite,goal:task.goal,side:activeSide,
    moves:stats.moves,steps:stats.steps,version,sessionId,message:lastMessage};
}
function cameraFor(name){
  const close=sides.includes(name),w=close?384:720,h=close?256:480;
  const cam=new T.PerspectiveCamera(close?68:41,w/h,dual()?(close?.008:.04):.002,6);
  if(close&&(dual()||usesOSC()||cfg.wrist!=null)){
    const k=dual()?cfg.wrists[sides.indexOf(name)]:cfg.wrist??sim.index(7,'robot0_eye_in_hand');
    const R=d.cam_xmat,base=9*k,axis=i=>new T.Vector3(R[base+i],R[base+i+3],R[base+i+6]);
    cam.position.set(...read3(d.cam_xpos,k));cam.up.copy(axis(1));
    cam.fov=m.cam_fovy[k];cam.updateProjectionMatrix();
    cam.lookAt(cam.position.clone().sub(axis(2)));
  }else if(close&&cfg.family==='desk'){
    // Stay to the side of the palm, looking along the changing finger axis.
    const p=new T.Vector3(...position()),basis=d.site_xmat,i=9*sim.index(6,'end_effector');
    const axis=k=>new T.Vector3(basis[i+k],basis[i+3+k],basis[i+6+k]);
    cam.position.copy(p).addScaledVector(axis(0),.093).addScaledVector(axis(2),-.086);
    cam.up.copy(axis(2)).negate();
    cam.lookAt(p.addScaledVector(axis(2),.027));
  }else if(close){
    const p=new T.Vector3(...position());
    const mw=cfg.family==='mw';
    const a=mw?.08:defaultView.yaw*deg2rad;
    const dist=mw?.115:cfg.family==='og'?.147:.118;
    cam.position.copy(p).add(new T.Vector3(dist*Math.cos(a),dist*Math.sin(a),.106));
    cam.up.set(-Math.cos(a),-Math.sin(a),0);cam.lookAt(p.clone().add(new T.Vector3(0,0,-.019)));
  }else{
    if(usesOSC()||cfg.family==='contact4'){cam.fov=m.cam_fovy[cfg.camera];cam.updateProjectionMatrix()}
    const view=name==='back'?{yaw:153,pitch:-55,distance:defaultView.distance}:overview;
    const yaw=view.yaw*deg2rad,pitch=-view.pitch*deg2rad;
    const center=new T.Vector3(...world.center);
    const dir=new T.Vector3(Math.cos(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch));
    cam.position.copy(center).addScaledVector(dir,view.distance);
    cam.up.set(...worldUp);cam.lookAt(center);
  }
  cam.updateMatrixWorld();
  const v=cam.matrixWorld.elements;
  return {w,h,cam,camera:{origin:cam.position.toArray(),right:v.slice(0,3),up:v.slice(4,7),
    forward:v.slice(8,11).map(n=>-n),focal:h/(2*Math.tan(cam.fov*deg2rad*.5)),width:w,height:h}};
}
function bindJoints(){
  const prefix=cfg.family==='mw'?'right_j':cfg.family==='fetch'?'robot0:':'joint';
  const joints=cfg.joints||(cfg.family==='fetch'?
    ['shoulder_pan','shoulder_lift','upperarm_roll','elbow_flex','forearm_roll','wrist_flex','wrist_roll'].map(s=>prefix+s+'_joint'):
    Array.from({length:7},(_,j)=>prefix+(j+Number(cfg.family==='franka'))));
  return joints.map(name=>{
    const j=sim.index(3,name);
    // The newer JS bindings cannot expose a typed array of C++ bools.
    // Read the individual joint flag once and release the borrowed view.
    let limited;
    if(['3.7.0','3.9.0','3.17.0','4.1.0'].includes(mj.mj_versionString())){
      const joint=m.jnt(j);
      try{limited=joint.limited}finally{joint.delete()}
    }else limited=m.jnt_limited[j];
    return {index:m.jnt_qposadr[j],range:limited?[m.jnt_range[2*j],m.jnt_range[2*j+1]]:[-2*Math.PI,2*Math.PI]};
  });
}
function readings(){
  const q=armJoints.map(j=>d.qpos[j.index]),ranges=armJoints.map(j=>j.range);
  const body=sim.index(1,cfg.hand||(cfg.family==='fetch'?'robot0:gripper_link':'hand'));
  const basis=[0,1,2].map(j=>read3(d.xmat,3*body+j));
  return {xyz:position(),basis,opening:sim.opening(),targetOpening:openingTarget,
    q,ranges,pads:touchReadings()};
}
function payload(request={}){
  const cloud=['arc','via'].includes(activePanel);
  const pixels=cloud||['ui','butler','tidy','rpent','urai','moss'].includes(activePanel);
  latestDepth={};world.sync();
  const head=capture('head',pixels,cloud);
  const wrists=Object.fromEntries(sides.map(name=>[name,capture(name,cloud||activePanel==='ui',cloud)]));
  const wrist=wrists[activeSide],pads=dual()?touchReadings(true):null;
  const arms=dual()?{left:bimanualReadings(0,pads),right:bimanualReadings(1,pads)}:{arm:readings()};
  const frame={...head,images:{wrist:wrist.rgb,...(dual()?{left:wrists.left.rgb,right:wrists.right.rgb}:{}),...(['lowcost','robopal'].includes(cfg.family)?{detail:wrist.rgb}:{})},views:cloud?{wrist,...(dual()?wrists:{}),back:capture('back',true,true)}:{},
    view:{...overview},viewDefault:defaultView,table:world.table,arms,step:stats.moves,
    reward:null,ended:finished,success:!!sim.firstHit||(cfg.family!=='og'&&sim.evaluate().success),engine:'MuJoCo '+mj.mj_versionString(),
    objects:objectPositions(),message:lastMessage,last:latestPath,
    controls:{grip:cfg.hasGrip,wristYaw:!!task.wristYaw,yawOnly:!!task.yawOnly,rotation:!!cfg.rotation&&(dual()||usesOSC()||cfg.family==='contact4'||cfg.family==='fruit'),joints:cfg.family==='nexus'}};
  const profile={id:task.id,task:displayTask(),label:task.goal||displayTask(),robot:task.robot,work:task.suite,driver:cfg.family==='nexus'?'so101':task.family};
  return {side:activeSide,panel:activePanel,goal:task.goal,attached:false,
    applied:request.action,panelState:request.panelState,
    state:{id:String(sessionId),version,profile,vocabulary,seed:cfg.seed,frame}};
}
function bimanualReadings(i,pads){
  const q=Array.from(d.qpos.subarray(i*8,i*8+6));
  const ranges=q.map((_,j)=>[cfg.lo[i*7+j],cfg.hi[i*7+j]]);
  return {xyz:position(i),basis:[0,1,2].map(j=>read3(d.site_xmat,3*cfg.tips[i]+j)),
    q,ranges,opening:sim.opening(i),targetOpening:sim.gripTarget(i),pads:pads.slice(2*i,2*i+2)};
}
function placementFeedback(v){
  if(v.ok&&!v.still)return tr('The objects are in place but still moving.','物体已就位，尚未静止。');
  switch(v.kind){
    case 'wrap':{
      if(!v.lifted)return tr('Lift the headset to at least 80 mm. Its current height is ','将耳机抬至至少 80 毫米。当前高度为 ')+(v.height*1000).toFixed(1)+' mm.';
      const names=zh?['顶部','前侧','后侧']:['top','front','back'];
      const missing=names.filter((_,i)=>!v.hit[i]);
      return missing.length?tr('Keep the headset up. Cable missing at the ','保持耳机抬起。耳机线还需经过')+missing.join(zh?'、':', ')+tr('.','。'):tr('Cable in all three zones.','耳机线已通过全部三个区域。');
    }
    case 'fold':{
      const gaps=[v.left,v.right].map(x=>(1000*x).toFixed(1)+' mm').join(' / ');
      return tr('Corner gaps, left / right: ','左右两侧角点间距：')+gaps+tr('. Both must be under 50 mm.','，均需小于 50 毫米。');
    }
    case 'rack':return tr('The bowl must touch the rack and sit above it.','碗要接触架子且位于架子上方。');
    case 'contact':return tr('The red mug must touch the plate.','红杯需接触盘子。');
    case 'letters':return tr('Letters in the target area: ','目标区内的字母：')+(v.present.join(', ')||'—');
    case 'marker':return v.clear?tr('Move the cap farther from the marker.','将笔帽与笔身拉得更开。'):
      tr('Leave both parts on the table, clear of the grippers.','将两部分留在桌上，夹爪与它们分离。');
    default:return tr('The object is outside the target region.','物体还未进入指定区域。');
  }
}
function alohaStatus(){
  if(sim.firstHit)return tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
  if(sim.horizon)return tr('Time limit reached. Submit this attempt.','已达到时间上限，请提交本轮。');
  const e=sim.evaluate();
  if(cfg.judge.kind!=='joint')return placementFeedback(e);
  if(e.ok&&!e.still)return tr('Wait for the object to settle.','等待物体静止。');
  return cfg.native==='DrawerOpen'?
    tr('Bottom drawer ','最下层抽屉 ')+(e.value*1000).toFixed(1)+tr(' mm open.',' 毫米。'):
    tr('Screen angle ','屏幕角度 ')+(-e.value/deg2rad).toFixed(1)+'°';
}
async function alohaMove(commands){
  if(sim.firstHit||sim.horizon)throw Error(alohaStatus());
  const targets=commands.map(cmd=>{
    const {i}=cmd;
    let xyz=cmd.xyz?tuple(cmd.xyz,4):null;
    if(cmd.mm){
      const p=xyz||position(i);
      xyz=tuple(cmd.mm,150).map((v,j)=>v/1000+p[j]);
    }
    return {i,xyz,deg:cmd.deg?tuple(cmd.deg,180):null,
      opening:cmd.opening===undefined?undefined:clipped(cmd.opening,0,1)};
  });
  const path=sim.plan(targets),actions=[];
  for(let k=1;k<=path.n+12&&!sim.firstHit&&!sim.horizon;k++){
    sim.step(path.at(k));
    actions.push(sim.last);
    if(k%7===0){
      world.sync();send({kind:'motion',rgb:capture('head').rgb});
      await new Promise(resolve=>setTimeout(resolve,16));
    }
  }
  stats.moves++;stats.steps+=actions.length;
  latestPath.push({step:stats.moves,arms:{left:position(0),right:position(1)}});
  stats.inputs.push({targets,steps:actions.length,actions});
  lastMessage=alohaStatus();
}
function alohaTimeline(arm){
  return {
    dt:m.opt.timestep*cfg.steps,gripper:true,
    ended:()=>!!(sim.firstHit||sim.horizon),
    sync:()=>world.sync(),
    write(point,record){
      const path=sim.plan([{i:arm,xyz:point.xyz,opening:point.opening}]);
      sim.step(path.at(1));
      if(point.first)stats.moves++;
      stats.steps++;record.actions.push(sim.last);
    },
    finish(){lastMessage=alohaStatus()}
  };
}
function alohaCheck(){
  const v=sim.evaluate(),ok=!!sim.firstHit;
  let reason,criterion;
  if(cfg.judge.kind==='joint'){
    const drawer=cfg.native==='DrawerOpen',scale=drawer?1000:1/deg2rad;
    const metric=drawer?tr('Bottom drawer ','底层抽屉 '):tr('Lid angle ','合盖角度 ');
    const measure=metric+((drawer?1:-1)*v.value*scale).toFixed(2)+(drawer?' mm':'°');
    const goal=drawer?tr('Open past 50 mm','拉开超过 50 毫米'):tr('Close below 0.01 rad','合盖至小于 0.01 弧度');
    reason=ok?tr('Goal reached. ','任务完成。'):v.ok?tr('The base was still moving. ','底座仍在运动。'):goal+'. ';
    reason+=measure;
    criterion=goal+tr(' and keep each base velocity component below 1 mm/s.','，底座各方向速度均小于 1 毫米/秒。');
  }else{
    reason=ok?tr('Goal reached.','任务完成。'):placementFeedback(v);
    criterion=cfg.native+' · '+cfg.judge.kind;
  }
  return {score:ok?100:0,reason:(sim.horizon?tr('Time limit. ','时间已到。'):'')+reason,
    moves:stats.moves,seconds:Math.round((performance.now()-stats.started)/1000),
    suite:task.suite,native:cfg.native,seed:cfg.seed,sourceVersion:cfg.sourceVersion,physics:mj.mj_versionString(),
    simulationSeconds:stats.steps*cfg.steps*m.opt.timestep,environmentSteps:stats.steps,judgeVersion:'browser-aloha-1',
    nativeTimeLimit:cfg.maxSteps,pastTimeLimit:false,truncated:sim.horizon,withinLimitSuccess:ok,
    check:{...v,criterion,mode:'first-hit'},
    inputs:stats.inputs};
}
function timelineDriver(arm){
  if(dual())return alohaTimeline(arm);
  const step=timedServo(sim,openingTarget);
  return {
    dt:m.opt.timestep*cfg.steps,gripper:cfg.hasGrip,
    ended:()=>!!(sim.firstHit||sim.out||(['fruit','geomotion'].includes(cfg.family)&&sim.horizon)),
    sync:()=>world.sync(),
    write(point,record){
      const {action,width}=step(point);
      openingTarget=width;
      if(point.first)stats.moves++;
      stats.steps++;
      record.actions.push(action);
      if(cfg.family==='hil')(record.penalties??=[]).push(sim.penalty);
    },
    finish(plan,stopped){
      if(sim.firstHit)lastMessage=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
      else if(sim.out)lastMessage=tr('Episode ended. Submit this attempt.','回合已结束，请提交本轮。');
      else if(sim.horizon)lastMessage=tr('Native time limit reached.','已达到原版步数上限。');
      else if(!stopped && distance(position(),plan.plan.at(-1).slice(0,3).map(x=>x/1000))>.014)
        lastMessage=tr('Contact, speed or reach limited the motion.','接触、速度或工作空间限制了移动。');
    }
  };
}
async function settleContact(actions){
  // The source requires 10 s without losing placement, or 2 s free of
  // robot force for Pivot. Never count the time spent reading the screen.
  const hold=[0,0,0,0,0,0,sim.gripCommand,100];
  for(let i=0;i<52&&sim.settling();i++){
    sim.step(hold);stats.steps++;actions.push(hold);
    if(i%6===5)await new Promise(resolve=>setTimeout(resolve,0));
  }
}
async function contactMove(cmd,goal,rot){
  const done=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
  if(sim.firstHit){lastMessage=done;return}
  const xyz=cmd.xyz||cmd.mm?goal:null,actions=[];
  const plan=sim.plan(xyz,rot.map(x=>x*deg2rad),openingTarget);
  stats.moves++;
  for(const a of plan){
    sim.step(a);stats.steps++;actions.push(a);
    if(sim.firstHit)break;
    if(actions.length%2===0){
      world.sync();send({kind:'motion',rgb:capture('head').rgb});
      await new Promise(resolve=>setTimeout(resolve,16));
    }
  }
  await settleContact(actions);
  const at=position();
  if(sim.firstHit)lastMessage=done;
  else if(cfg.kind==='wipe')lastMessage=tr('Cleaned ','已清除 ')+sim.wiped.size+' / '+cfg.task.markers.length;
  else if(xyz&&distance(goal,at)>.01)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
  latestPath.push({step:stats.moves,arms:{arm:at}});
  stats.inputs.push({xyz,deg:rot,opening:openingTarget,steps:actions.length,actions});
}

// A command describes a desired change of the picking tip. Each sample
// sent to Fruit Gym stays inside the original seven-dimensional action box.
async function fruitMove(cmd,goal,rot){
  const complete=tr('All ripe stems grasped. Submit with Finish.','已完成采摘，请点击结束提交。');
  const timed=tr('Step limit reached. Finish or reset.','已达到步数上限，请提交或重置。');
  if(sim.firstHit||sim.horizon){lastMessage=sim.firstHit?complete:timed;return}
  const grasp=cmd.opening!==undefined,actions=[];
  const tool=sim.plan(goal,rot.map(a=>a*deg2rad),openingTarget);
  const reach=distance(position(),goal),turn=Math.hypot(...rot)*deg2rad;
  const budget=Math.min(96,Math.max(8,Math.ceil(2.3*reach/cfg.posScale+turn/cfg.rotScale)+6));
  let closing=0;
  for(let i=0;i<budget+(grasp?35:0);i++){
    const a=tool.action();
    sim.step(a);stats.steps++;actions.push(a);
    if(sim.firstHit||sim.horizon)break;
    if((openingTarget<.5)===(sim.gripCommand===0))closing++;
    if(tool.arrived()&&(!grasp||closing>=(openingTarget<.5?22:7)))break;
    if(i%6===5){
      world.sync();send({kind:'motion',rgb:capture('head').rgb});
      await new Promise(resolve=>setTimeout(resolve,16));
    }
  }
  stats.moves++;
  const at=position(),r=sim.evaluate();
  latestPath.push({step:stats.moves,arms:{arm:at}});
  stats.inputs.push({xyz:goal,rotation:rot,opening:openingTarget,actions,steps:actions.length});
  if(sim.firstHit)lastMessage=complete;
  else if(sim.horizon)lastMessage=timed;
  else if(distance(goal,at)>.006)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
  else if(r.count>1)lastMessage=tr('Ripe strawberries picked ','已采摘成熟草莓 ')+r.picked+' / '+r.count;
  else lastMessage=tr('Aim both pads at the stem, above the red fruit.','将两侧夹指对准红草莓上方的果梗。');
}

async function moveTogether(commands){
  if(dual())return alohaMove(commands);
  if(commands.length!==1||commands[0].i!==0)throw Error('This environment uses a single arm.');
  const cmd=commands[0],from=position();
  const desk=cfg.family==='desk',og=cfg.family==='og';
  const rot=cmd.deg?tuple(cmd.deg,180):[0,0,0];
  if(!usesOSC()&&cfg.family!=='fruit'&&cfg.family!=='contact4'&&rot.some((v,i)=>Math.abs(v)>.0001&&!((desk||og)&&i===2)))throw Error(og?'Only tool yaw is available.':desk?
    'Only wrist joint 7 can rotate independently.':'This task has a fixed wrist orientation.');
  let goal=cmd.xyz?tuple(cmd.xyz,4):from;
  if(cmd.mm)goal=tuple(cmd.mm,150).map((x,i)=>goal[i]+x/1000);
  if(cmd.opening!==undefined&&cfg.hasGrip)openingTarget=clipped(cmd.opening,0,1);
  if(cfg.family==='fruit')return fruitMove(cmd,goal,rot);
  if(cfg.family==='contact4')return contactMove(cmd,goal,rot);
  if(cfg.family==='robopal'){
    const xyz=cmd.xyz||cmd.mm?goal:undefined,actions=[];
    stats.moves++;
    // Track the user's chosen point with the native 20 Hz velocity commands.
    // Hold the previous joint target when only the fingers are commanded.
    const count=xyz?15:10;
    for(let i=0;i<count;i++){
      const action=sim.action(xyz,openingTarget);
      sim.step(action);stats.steps++;actions.push(action);
      if(i>=5&&xyz&&distance(goal,position())<.002&&cmd.opening===undefined)break;
      if(i===4||i===9){
        world.sync();send({kind:'motion',rgb:capture('head').rgb});
        await new Promise(resolve=>setTimeout(resolve,16));
      }
    }
    const at=position();
    if(xyz&&distance(at,xyz)>.01)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    else if(sim.horizon)lastMessage=tr('Extended practice · native time limit reached.','已达到原版步数上限，进入延长练习。');
    latestPath.push({step:stats.moves,arms:{arm:at}});
    stats.inputs.push({xyz,opening:openingTarget,steps:actions.length,actions});
    return;
  }
  if(cfg.family==='lowcost'){
    const completed=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
    if(sim.firstHit){lastMessage=completed;return}
    const xyz=cmd.xyz||cmd.mm?goal:undefined,actions=[];
    stats.moves++;
    // Reobserve after each native sample. Submit bounded EE actions only.
    const budget=Math.max(xyz?6:1,cmd.opening===undefined?1:17);
    for(let i=0;i<budget;i++){
      const a=sim.action(xyz||position(),openingTarget);
      sim.step(a);stats.steps++;actions.push(a);
      if(sim.firstHit)break;
      const near=!xyz||distance(position(),goal)<.003;
      if(near&&(cmd.opening===undefined||Math.abs(openingTarget-sim.opening())<.025))break;
      if(i===5||i===11){
        world.sync();send({kind:'motion',rgb:capture('head').rgb});
        await new Promise(resolve=>setTimeout(resolve,16));
      }
    }
    const reached=position();
    if(sim.firstHit)lastMessage=completed;
    else if(xyz&&distance(goal,reached)>.01)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    else if(sim.horizon)lastMessage=tr('Extended practice · native time limit reached.','已达到原版步数上限，进入延长练习。');
    latestPath.push({step:stats.moves,arms:{arm:reached}});
    stats.inputs.push({xyz,opening:openingTarget,steps:actions.length,actions});
    return;
  }
  if(cfg.family==='nexus'){
    const completed=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
    if(sim.firstHit){lastMessage=completed;return}
    const xyz=cmd.xyz||cmd.mm?goal:undefined;
    const actions=[],plan=sim.plan({xyz,joints:cmd.joints,opening:openingTarget});
    stats.moves++;
    for(const a of plan){
      sim.step(a);stats.steps++;actions.push(a);
      if(sim.firstHit)break;
      if(actions.length%24===0&&actions.length<plan.length){
        world.sync();send({kind:'motion',rgb:capture('head').rgb});
        await new Promise(resolve=>setTimeout(resolve,16));
      }
    }
    const reached=position();
    if(sim.firstHit)lastMessage=completed;
    else if(xyz&&distance(goal,reached)>.01)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    else if(sim.horizon)lastMessage=tr('Extended practice · native time limit reached.','已达到原版步数上限，进入延长练习。');
    latestPath.push({step:stats.moves,arms:{arm:reached}});
    stats.inputs.push({xyz,joints:cmd.joints,opening:openingTarget,steps:actions.length,actions});
    return;
  }
  if(cfg.family==='hil'){
    const completed=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
    const outside=tr('Cube outside the workspace. Reset to try again.','方块超出工作区，请重置。');
    if(sim.firstHit||sim.out){lastMessage=sim.firstHit?completed:outside;return}
    const actions=[],penalties=[];
    // A gripper-only command holds the previous mocap target. Cartesian
    // moves use the same normalized increments as the native EE wrapper.
    const target=goal.map((x,i)=>cmd.xyz||cmd.mm?clamp(x,cfg.low[i],cfg.high[i]):d.mocap_pos[i]);
    const delta=target.map((x,i)=>x-d.mocap_pos[i]);
    const ticks=Math.ceil(Math.max(...delta.map((x,i)=>Math.abs(x)/cfg.scale[i])));
    stats.moves++;
    for(let i=0;i<ticks+6;i++){
      const a=target.map((x,j)=>Math.fround(clamp((x-d.mocap_pos[j])/cfg.scale[j]/Math.max(1,ticks-i),-1,1)));
      a.push(Math.fround(clamp(1+sim.gripCommand-openingTarget,0,2)));
      sim.step(a);stats.steps++;actions.push(a);penalties.push(sim.penalty);
      if(sim.firstHit||sim.out)break;
      if(i>=ticks+2&&distance(position(),target)<.0016&&(cmd.opening===undefined||i>=4))break;
    }
    const reached=position();
    if(sim.firstHit)lastMessage=completed;
    else if(sim.out)lastMessage=outside;
    else if(distance(goal,reached)>.014)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    else if(sim.horizon)lastMessage=tr('Extended practice · native time limit reached.','已达到原版步数上限，进入延长练习。');
    latestPath.push({step:stats.moves,arms:{arm:reached}});
    stats.inputs.push({xyz:goal,opening:openingTarget,steps:actions.length,actions,penalties});
    return;
  }
  if(usesOSC()){
    const limitReached=()=>cfg.family==='geomotion'&&sim.horizon;
    const limitMessage=tr('Time limit reached. Submit this attempt.','已达到时间上限，请提交本轮。');
    if(limitReached()){lastMessage=limitMessage;return}
    const ended=tr('Push ended. The object rose over 10 cm above the bin floor. Reset to retry.','推移任务结束。物体离箱底超过 10 厘米，请重试。');
    if(sim.out){lastMessage=ended;return}
    const completed=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
    if(sim.firstHit){lastMessage=completed;return}
    const turn=cfg.family==='suite'||rot.some(x=>Math.abs(x)>.0001);
    const target=sim.rotateBy(rot.map(v=>v*deg2rad),sim.basis());
    const cap=Math.min(88,Math.max(18,Math.ceil(distance(from,goal)/.011)+14,
      Math.ceil(Math.hypot(...rot)/6)+14));
    const actions=[];
    let prev=from,stable=0,angle=0;
    stats.moves++;
    for(let j=0;j<cap;j++){
      const p=position(),delta=goal.map((v,i)=>v-p[i]);
      const a=delta.map((v,i)=>clamp((v-1.6*(p[i]-prev[i]))/cfg.scale[i],-1,1));
      const b=turn?sim.rotationError(target,sim.basis()):[0,0,0];
      const level=openingTarget-sim.gripCommand;
      const raw=[...a,...b.map((x,i)=>clamp(x/cfg.scale[3+i],-1,1)),Math.abs(level)<.0625?0:-Math.sign(level)];
      prev=p;
      sim.step(raw);stats.steps++;actions.push(raw);
      if(sim.firstHit||sim.out||limitReached())break;
      const now=position();
      angle=turn?Math.hypot(...sim.rotationError(target,sim.basis())):0;
      stable=distance(goal,now)<.002&&distance(now,p)<.0007&&angle<.018?stable+1:0;
      if(stable>=2&&j>=(cmd.opening===undefined?3:15)&&Math.abs(level)<=.063)break;
    }
    const reached=position();
    if(sim.firstHit)lastMessage=completed;
    else if(sim.out)lastMessage=ended;
    else if(limitReached())lastMessage=limitMessage;
    else if(sim.horizon)lastMessage=tr('Extended practice · native time limit reached.','已达到原版步数上限，进入延长练习。');
    else if(distance(goal,reached)>.014||angle>.10)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    latestPath.push({step:stats.moves,arms:{arm:reached}});
    stats.inputs.push({xyz:goal,degrees:rot,opening:openingTarget,steps:actions.length,actions});
    return;
  }
  const mw=cfg.family==='mw', fetchRobot=cfg.family==='fetch';
  let delta=goal.map((x,i)=>x-from[i]);
  // Integrate Meta-World displacements at the mocap body; Fetch and Franka
  // define their actions relative to the measured end effector each step.
  const aim=mw?delta.map((v,i)=>clamp(d.mocap_pos[i]+v,cfg.low[i],cfg.high[i])):goal;
  if(og){
    const completed=tr('Goal reached. Submit this attempt.','已达到目标，请提交本轮。');
    if(sim.firstHit){lastMessage=completed;return}
    const angle=sim.yaw()+rot[2]*deg2rad;
    const budget=Math.min(86,Math.ceil(distance(from,goal)/.014+Math.abs(rot[2])/5)+18);
    let count=0,lastPaint=performance.now();
    stats.moves++;
    for(let j=0;j<budget;j++){
      sim.step(sim.action(goal,angle,openingTarget));
      stats.steps++;count++;
      if(sim.firstHit)break;
      const diff=angle-sim.yaw();
      if(j>=2&&distance(position(),goal)<.0026&&Math.abs(Math.atan2(Math.sin(diff),Math.cos(diff)))<.012&&
         (cmd.opening===undefined||j>=8)&&!sim.evaluate().success)break;
      if(count%8===0||performance.now()-lastPaint>105){
        world.sync();send({kind:'motion',rgb:capture('head').rgb});
        await new Promise(resolve=>setTimeout(resolve,16));lastPaint=performance.now();
      }
    }
    // Give the upstream pre-action check its next tick once the target is met.
    if(!sim.firstHit&&sim.evaluate().success){
      sim.step(sim.action(goal,angle,openingTarget));stats.steps++;count++;
    }
    const reached=position();
    if(sim.firstHit)lastMessage=completed;
    else if(distance(goal,reached)>.01)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    latestPath.push({step:stats.moves,arms:{arm:reached}});
    stats.inputs.push({xyz:goal,yawDegrees:rot[2],opening:openingTarget,steps:count});
    return;
  }
  if(desk){
    // RoboDesk's five-element action addresses Cartesian IK, joint 7 and
    // the finger opening. Servo against the measured pose at each step.
    const wrist=clamp(d.qpos[6]+rot[2]*deg2rad,...cfg.limits[6]);
    const span=cfg.wristScale*(cfg.limits[6][1]-cfg.limits[6][0])*.5;
    const budget=Math.min(780,Math.max(45,Math.ceil(distance(from,goal)/.00125)+40,
      Math.ceil(Math.abs(rot[2])*2)+40));
    let lastPaint=performance.now(),count=0,anchor=from,angle=d.qpos[6];
    stats.moves++;
    for(let j=0;j<budget;j++){
      const p=position();
      const a=aim.map((x,i)=>clamp((x-p[i])/cfg.scale,-1,1));
      a.push(rot[2]?clamp((wrist-d.qpos[6])/span,-1,1):0,openingTarget*2-1);
      sim.step(a);stats.steps++;count++;
      const reached=position();
      if(distance(reached,goal)<.0008&&(!rot[2]||Math.abs(wrist-d.qpos[6])<.002)&&
         (cmd.opening===undefined||j>=33))break;
      if(count%35===0){
        if(distance(reached,anchor)<.0002&&Math.abs(d.qpos[6]-angle)<.001)break;
        anchor=reached;angle=d.qpos[6];
      }
      if(count%30===0||performance.now()-lastPaint>110){
        world.sync();send({kind:'motion',rgb:capture('head').rgb});
        await new Promise(resolve=>setTimeout(resolve,16));lastPaint=performance.now();
      }
    }
    const reached=position();
    if(distance(goal,reached)>.01)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
    latestPath.push({step:stats.moves,arms:{arm:reached}});
    stats.inputs.push({xyz:goal,wristDegrees:rot[2],opening:openingTarget,steps:count});
    return;
  }
  const step=mw?cfg.scale:.05;
  const n=Math.max(1,Math.ceil(Math.max(...delta.map(Math.abs))/step));
  const settle=mw?10:fetchRobot?4:1;
  const nmax=Math.min(n+settle,mw?112:32);
  stats.moves++;
  let lastPaint=performance.now(),count=0;
  for(let j=0;j<nmax;j++){
    const base=mw?d.mocap_pos:position();
    const action=aim.map((x,i)=>clamp((x-base[i])/step,-1,1));
    // Preserve the straight direction of a Cartesian drag or a long move.
    if(!mw){
      const denom=Math.max(step,...aim.map((x,i)=>Math.abs(x-base[i])));
      for(let i=0;i<3;i++)action[i]=(aim[i]-base[i])/denom;
    }
    if(mw){
      const force=openingTarget===0?1:openingTarget===1?-1:
        clamp((sim.opening()-openingTarget)*4,-1,1);
      action.push(force);
    }else if(fetchRobot||cfg.hasGrip){
      const target=openingTarget===0?-1:openingTarget===1?1:
        (openingTarget-sim.opening())*(fetchRobot?.05:.4);
      action.push(cfg.hasGrip?target:0);
    }
    sim.step(action);stats.steps++;count++;
    if(j>=n-1&&!mw&&distance(position(),goal)<.0008&&
       (cmd.opening===undefined||j>=settle-1))break;
    if(j<nmax-1&&(performance.now()-lastPaint>95||(j<n-1&&(j+1)%(mw?5:2)===0))){
      world.sync();send({kind:'motion',rgb:capture('head').rgb});
      await new Promise(resolve=>setTimeout(resolve,16));lastPaint=performance.now();
    }
  }
  const reached=position();
  if(distance(goal,reached)>.027)lastMessage=tr('Motion limited by contact or reach.','接触或工作空间限制了移动。');
  latestPath.push({step:stats.moves,arms:{arm:reached}});
  stats.inputs.push({xyz:goal,opening:openingTarget,steps:count});
}
function verdict(){
  if(dual())return alohaCheck();
  const v=sim.firstHit||sim.evaluate(),og=cfg.family==='og',hil=cfg.family==='hil',compo=cfg.family==='compo',bounded=hil||cfg.family==='geomotion'||cfg.family==='fruit'||cfg.family==='nexus'||cfg.family==='lowcost'||compo||cfg.family==='robopal',ok=(og||bounded)&&cfg.family!=='robopal'?!!sim.firstHit:v.success;
  const scale=v.unit==='m'?1000:180/Math.PI,unit=v.unit==='m'?' mm':'°';
  const termSummary=v.terms?.map(x=>x.op+'('+[x.argument,x.destination].filter((s,i,all)=>s!=null&&all.indexOf(s)===i).join(', ')+') '+(x.met?'✓':'✗')).join(' · ');
  const gap=termSummary||(v.error*scale).toFixed(2)+unit+(v.strict?' < ':' ≤ ')+(v.tolerance*scale).toFixed(2)+unit;
  const criterion=cfg.family==='fruit'?'Both pads on a ripe stem with displacement < 50 mm. '+v.picked+'/'+v.count+' picked.':og?[cfg.kind!=='puzzle'&&gap,cfg.targetButtons.length&&('button mismatches: '+v.wrong)].filter(Boolean).join(' · '):gap;
  const reason=termSummary?(ok?tr('All task conditions met.','所有任务条件已满足。'):tr('Still needed: ','仍需完成 ')+
    v.terms.filter(x=>!x.met).map(x=>x.op+' '+[x.argument,x.destination].filter((s,i,all)=>s!=null&&all.indexOf(s)===i)
      .map(k=>k.replaceAll('_',' ')).join(' → ')).join(' · ')):og&&v.wrong?
    tr('Buttons still out of place: ','尚未匹配的按钮数量为 ')+v.wrong:
    (og||cfg.family==='desk')?(ok?
    tr('Goal reached at step '+v.step+'.','第 '+v.step+' 步达到了目标。'):
    tr('Goal not reached. Largest remaining gap: ','未达到目标，当前最大差距为 ')+(v.error*scale).toFixed(2)+unit):
    ok?tr('Goal reached.','已达到目标。'):!v.extra?
    tr('The required contact or alignment was not maintained.','未满足接触或对齐条件。'):
    tr('Goal error','目标误差')+' '+(v.error*scale).toFixed(2)+unit+tr(' · required ',' · 要求 ')+
      (v.strict?'< ':'≤ ')+(v.tolerance*scale).toFixed(2)+unit;
  const extended=bounded&&stats.steps>cfg.maxSteps;
  const result=cfg.family==='geomotion'&&!ok?(
    (sim.horizon?tr('Time limit reached. ','已达到时间上限。'):'')+
    (v.terms.every(x=>x.met)?tr('The goal must hold for 0.5 s after release.','松开后需要连续满足目标 0.5 秒。'):reason)):
    cfg.family==='fruit'?(ok?tr('All ripe stems grasped.','所有成熟果梗已夹住。'):
    sim.horizon?tr('The step limit was reached before all ripe stems were grasped.','步数用尽，未采摘全部成熟草莓。'):
    v.count>1?tr('Ripe strawberries picked ','已采摘成熟草莓 ')+v.picked+'/'+v.count+tr('. Wait until each picked fruit disappears.','。请等到每颗已采摘的果实消失。'):
    v.bad?tr('Both pads touched other objects.','两侧夹指都碰到了其他物体。'):
    !v.contact?tr('Both inner pads must touch the ripe stem.','两侧夹指内侧需要接触成熟草莓的果梗。'):
    tr('The berry moved 50 mm or more.','果实位移达到或超过了 50 毫米。')):
    compo&&sim.out&&!ok?tr('Push ended. The object rose over 10 cm above the bin floor.','推移任务结束。物体离箱底超过 10 厘米。'):
    hil&&sim.out&&!ok?tr('Cube outside the workspace.','方块超出工作区。'):reason;
  return {score:ok?100:0,reason:extended?tr('Extended practice · ','延长练习 · ')+result:result,moves:stats.moves,seconds:Math.round((performance.now()-stats.started)/1000),
    suite:task.suite,native:cfg.native,seed:cfg.seed,sourceVersion:cfg.sourceVersion,physics:mj.mj_versionString(),
    simulationSeconds:cfg.family==='fruit'?stats.steps*cfg.steps*m.opt.timestep:d.time-cfg.time,environmentSteps:cfg.family==='contact4'?sim.ticks:stats.steps,judgeVersion:'browser-predicate-v1',
    ...(cfg.family==='zoo'||compo||hil?{lastReward:sim.lastReward}:{}),
    ...(compo?{overLift:sim.out}:{}),
    ...(bounded?{nativeTimeLimit:cfg.maxSteps,pastTimeLimit:extended,truncated:sim.horizon,
      withinLimitSuccess:ok&&!extended}:{}),
    check:{...v,criterion,target:cfg.target,mode:task.successMode||'final'},inputs:stats.inputs};
}
async function handle(req){
  if(req.kind==='init')return setup(req);
  if(!sim)throw Error('The simulator has not started.');
  if(req.kind==='reset')start();
  if(finished)throw Error('Start a fresh attempt.');
  if(['switch','reset'].includes(req.kind)){
    if(dual())activeSide=sides.includes(req.arm)?req.arm:'left';
    activePanel=req.panel;latestPath=[];lastMessage='';version++;
    send({kind:'mounted',status:description(),data:payload()});
  }else if(req.kind==='action'){
    if(req.version!==version)throw Error('The view changed. Use the latest frame.');
    await dispatch(req.action);
    send({kind:'frame',status:description(),data:payload(req)});
  }else if(req.kind==='sensor'){
    const name=['wrist','left_wrist','arm'].includes(req.sensor)?'arm':'head';
    const sensor=dual()?({left_wrist:'left',right_wrist:'right',wrist:activeSide,
      arm:activeSide,left:'left',right:'right'}[req.sensor]||'head'):name;
    const image=latestDepth[sensor];
    if(req.version!==version||!image)throw Error('Select a point in the current view.');
    send({kind:'sensor',data:{sensor:{...image.camera,depth:b64(image.full)}}});
  }else if(req.kind==='finish'){
    if(cfg.family==='contact4'&&sim.settling()){
      const actions=[];
      await settleContact(actions);
      stats.inputs.push({settle:true,steps:actions.length,actions});
    }
    finished=true;
    send({kind:'result',status:description(),result:verdict()});
  }else throw Error('Unknown simulation command.');
}
webLink.port1.onmessage=e=>{
  if(e.data.kind==='timeline'){timedControl(e.data);return}
  serial=serial.then(()=>handle(e.data)).catch(error=>{
    send({kind:!sim||e.data.kind==='init'?'fatal':'error',message:String(error.message||error)});
  });
};
if(parent!==window)parent.postMessage({kind:'roboui-engine'},'*',[webLink.port2]);
else location.replace('./'+location.search);
