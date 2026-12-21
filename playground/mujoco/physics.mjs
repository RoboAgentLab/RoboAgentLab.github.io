import {alohaDriver} from './aloha.mjs';
import {fruitDriver} from './fruit.mjs';
import {contactDriver} from './contact4.mjs';
import {nexusDriver} from './nexus.mjs';
import {oscDriver} from './osc.mjs';
import {ogDriver} from './og.mjs';
import {robopalDriver} from './robopal.mjs';
import {lowcostDriver} from './lowcost.mjs';
import {deskDriver} from './desk.mjs';
// The same functions are exercised by the offline Python↔WASM differential test.
// Only the official environment action enters the physics step. A GUI command
// can contain several such steps. Neither scoring nor scene rendering writes poses.
const limit = (x, low, high) => Math.max(low, Math.min(high, x));
const read3 = (a, i) => [a[i*3], a[i*3+1], a[i*3+2]];
const shift = (p, x, y, z) => [p[0]+x, p[1]+y, p[2]+z];
const distance = (a,b,s=[1,1,1]) => Math.hypot(...a.map((v,i)=>(v-b[i])*s[i]));

function unpackBytes(bytes){
  const size = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const names = JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+size)));
  const files = new Map();
  let pos = 4+size;
  for(const [key,n] of names){
    if(!key || key.split('/').some(k=>!k||k==='.'||k==='..') || files.has(key) ||
       !Number.isInteger(n) || n < 0 || pos+n>bytes.length)throw Error('Invalid simulation pack.');
    files.set(key,bytes.subarray(pos,pos+n));
    pos += n;
  }
  if(pos!==bytes.length)throw Error('Incomplete simulation pack.');
  return files;
}

function installModel(mj, common, local){
  const cfg = JSON.parse(new TextDecoder().decode(local.get('reset.json')));
  const base = '/robots/'+cfg.family+'/';
  const fs = mj.FS;
  for(const files of [common,local]){
    for(const [key,data] of files){
      if(key==='reset.json')continue;
      const path = base+key;
      fs.mkdirTree(path.slice(0,path.lastIndexOf('/')));
      fs.writeFile(path,data);
    }
  }
  const m = (mj.MjModel.mj_loadXML??mj.MjModel.loadFromXML)(base+cfg.xml);
  if(!m)throw Error('MuJoCo could not compile this task.');
  if([m.nbody,m.ngeom,m.njnt,m.nsite,m.nq,m.nv,m.nu,m.nmocap].some((v,i)=>v!==cfg.shape[i])){
    m.delete(); throw Error('The compiled model does not match this task.');
  }
  for(const [key,edits] of Object.entries(cfg.changes)){
    const view=m[key];
    for(const [i,v] of edits)view[i]=v;
  }
  const d = new mj.MjData(m), cache = new Map();
  const index = (kind, name) => {
    const key=kind+'/'+name;
    if(!cache.has(key)){
      const id=mj.mj_name2id(m,kind,name);
      if(id<0)throw Error('Missing model element: '+name);
      cache.set(key,id);
    }
    return cache.get(key);
  };
  const site = name => read3(d.site_xpos,index(6,name));
  const body = name => read3(d.xpos,index(1,name));
  const geom = name => read3(d.geom_xpos,index(5,name));
  const joint = name => d.qpos[m.jnt_qposadr[index(3,name)]];
  if(cfg.family==='aloha')return alohaDriver({mj,m,d,cfg,index,limit});
  if(['lib','geomotion','suite','zoo','compo','hil'].includes(cfg.family))return oscDriver({mj,m,d,cfg,index,site,limit,distance});
  if(cfg.family==='nexus')return nexusDriver({mj,m,d,cfg,index,site,limit,distance});
  if(cfg.family==='og')return ogDriver({mj,m,d,cfg,index,site,geom,joint,limit,distance});
  if(cfg.family==='robopal')return robopalDriver({mj,m,d,cfg,index,site,body,limit,distance});
  if(cfg.family==='lowcost')return lowcostDriver({mj,m,d,cfg,index,site,body,limit,distance});
  if(cfg.family==='fruit')return fruitDriver({mj,m,d,cfg,index,site,body,limit,distance});
  if(cfg.family==='contact4')return contactDriver({mj,m,d,cfg,index,site,limit});
  if(cfg.family==='desk')return deskDriver({mj,m,d,cfg,index,body,site,geom,joint,limit,distance});
  const mw = cfg.family==='mw', fetchRobot = cfg.family==='fetch';
  const fingerIds = (mw ? ['leftpad','rightpad'] : fetchRobot ?
    ['robot0:l_gripper_finger_link','robot0:r_gripper_finger_link'] :
    ['left_finger','right_finger']).map(n=>index(1,n));
  const midpoint = (p,q)=>p.map((v,i)=>(v+q[i])*.5);
  function tcp(){
    if(mw)return midpoint(site('leftEndEffector'),site('rightEndEffector'));
    return site(fetchRobot?'robot0:grip':'ee_center_site');
  }
  function opening(){
    if(!cfg.hasGrip)return 0;
    if(mw)return limit(distance(body('rightclaw'),body('leftclaw'))/.1,0,1);
    const gap = fetchRobot ? joint('robot0:l_gripper_finger_joint')+joint('robot0:r_gripper_finger_joint')
                            : joint('finger_joint1')+joint('finger_joint2');
    return limit(gap/(fetchRobot?.10:.08),0,1);
  }
  function reset(){
    mj.mj_resetData(m,d);
    for(const [name,values] of Object.entries(cfg.state))d[name].set(values);
    d.time=cfg.time;
    mj.mj_forward(m,d);
  }
  function step(raw){
    if(raw.length!==((mw||fetchRobot||cfg.hasGrip)?4:3)||!raw.every(Number.isFinite)){
      throw Error('Invalid native action.');
    }
    const a=raw.map(v=>limit(v,-1,1)), grip=cfg.hasGrip?a[3]:0;
    if(mw){
      const p=d.mocap_pos;
      for(let i=0;i<3;i++)p[i]=limit(p[i]+a[i]*cfg.scale,cfg.low[i],cfg.high[i]);
      d.mocap_quat.set([1,0,1,0]);d.ctrl.set([grip,-grip]);
    }else if(fetchRobot){
      const id=index(1,'robot0:gripper_link');
      for(let j=0;j<m.nu;j++){
        const q=m.jnt_qposadr[m.actuator_trnid[2*j]];
        d.ctrl[j]=m.actuator_biastype[j] ? d.qpos[q]+grip : grip;
      }
      for(let i=0;i<3;i++)d.mocap_pos[i]=d.xpos[3*id+i]+a[i]*.05;
      for(let i=0;i<4;i++)d.mocap_quat[i]=d.xquat[4*id+i]+(i%2?0:1);
    }else{
      const width=joint('finger_joint1')+joint('finger_joint2')+.2*grip;
      const ctrl=cfg.hasGrip?limit(width*.5,m.actuator_ctrlrange[2*m.nu-2],m.actuator_ctrlrange[2*m.nu-1]):0;
      d.ctrl[m.nu-1]=d.ctrl[m.nu-2]=ctrl;
      const pos=tcp().map((v,i)=>v+a[i]*.05);
      pos[2]=Math.max(0,pos[2]);d.mocap_pos.set(pos);d.mocap_quat.set(cfg.rotation);
    }
    for(let j=0;j<cfg.steps;j++)mj.mj_step(m,d);
    if(fetchRobot&&!cfg.hasGrip){
      for(const id of fingerIds)d.qpos[m.jnt_qposadr[m.body_jntadr[id]]]=0;
      mj.mj_forward(m,d);
    }else if(mw){
      mj.mj_forward(m,d);
    }
    if(!d.qpos.every(Number.isFinite))throw Error('Physics became unstable. Reset this attempt.');
  }
  function touches(geomId,pad){
    const id=index(5,pad), all=d.contact;
    try{
      for(let j=0;j<d.ncon;j++){
        const hit=all.get(j);
        try{
          if(((hit.geom1===id&&hit.geom2===geomId)||(hit.geom2===id&&hit.geom1===geomId))&&
             hit.efc_address>=0&&d.efc_force[hit.efc_address]>0)return true;
        }finally{hit.delete()}
      }
    }finally{all.delete()}
    return false;
  }
  const name=cfg.native.replace(/-v3$/,'');
  function object(){
    if(fetchRobot)return cfg.id==='fetch-reach'?tcp():site('object0');
    if(!mw)return site('obj_site');
    switch(name){
      case 'assembly':case 'disassemble':return site('RoundNut-8');
      case 'basketball':return body('bsktball');
      case 'box-close':return body('top_link');
      case 'button-press-topdown':case 'button-press-topdown-wall':return shift(body('button'),0,0,.193);
      case 'button-press':case 'button-press-wall':return shift(body('button'),0,-.193,0);
      case 'coffee-button':return site('buttonStart');
      case 'dial-turn':{
        const a=joint('knob_Joint_1');
        return shift(body('dial'),Math.sin(a)*.05,-Math.cos(a)*.05,0);
      }
      case 'door-close':case 'door-open':return geom('handle');
      case 'door-lock':return site('lockStartLock');
      case 'door-unlock':return site('lockStartUnlock');
      case 'drawer-close':case 'drawer-open':return shift(body('drawer_link'),0,-.16,name==='drawer-close'?.05:0);
      case 'faucet-open':return shift(site('handleStartOpen'),0,0,-.01);
      case 'faucet-close':return shift(site('handleStartClose'),0,0,-.01);
      case 'hammer':return body('hammer');
      case 'handle-press-side':case 'handle-press':return site('handleStart');
      case 'handle-pull-side':return site('handleCenter');
      case 'handle-pull':return site('handleRight');
      case 'lever-pull':return site('leverStart');
      case 'pick-place-wall':case 'push-wall':case 'push-back':return geom('objGeom');
      case 'plate-slide':case 'plate-slide-side':case 'plate-slide-back':case 'plate-slide-back-side':return geom('puck');
      case 'peg-insert-side':return site('pegGrasp');
      case 'peg-unplug-side':return site('pegEnd');
      case 'soccer':return body('soccer_ball');
      case 'stick-pull':case 'stick-push':return body('stick');
      case 'window-close':return site('handleCloseStart');
      case 'window-open':return site('handleOpenStart');
      case 'bin-picking':case 'coffee-pull':case 'coffee-push':case 'hand-insert':
      case 'pick-place':case 'pick-out-of-hole':case 'push':case 'reach':case 'reach-wall':
      case 'shelf-place':case 'sweep':case 'sweep-into':return body('obj');
      default: throw Error('No object mapping for '+name);
    }
  }
  // Meta-World 3.0.0 v2 reward implementation: reproduce the success bit,
  // not the shaped reward. Preserve strict comparisons and exceptional cases.
  function evaluate(){
    const p=object(),t=cfg.target;
    const check=(error,tolerance=cfg.radius,strict=false,extra=true,unit='m')=>({
      success:extra&&(strict?error<tolerance:error<=tolerance),error,tolerance,strict,extra,unit});
    if(!mw)return check(distance(p,t),cfg.radius,true);
    const axis=(i,n)=>check(Math.abs(p[i]-t[i]),n);
    switch(name){
      case 'assembly':{
        const c=site('RoundNut');
        return check(Math.hypot(c[0]-t[0],c[1]-t[1]),.02,true,c[2]<t[2]);
      }
      case 'basketball':return check(distance(p,[t[0],t[1],.3],[1,1,2]));
      case 'bin-picking':case 'hand-insert':case 'push':case 'sweep':return check(distance(p,t),.05);
      case 'box-close':return check(distance(p,t),.08,true);
      case 'button-press-topdown':case 'button-press-topdown-wall':return axis(2,.024);
      case 'button-press':case 'coffee-button':return axis(1,.02);
      case 'button-press-wall':return axis(1,.03);
      case 'coffee-pull':case 'coffee-push':return check(distance(p,t),.07);
      case 'dial-turn':return check(distance(p,t));
      case 'disassemble':return check(t[2]-p[2],0,true);
      case 'door-close':case 'handle-pull-side':return check(distance(p,t),.08);
      case 'door-open':return axis(0,.08);
      case 'door-lock':return axis(2,.02);
      case 'door-unlock':return axis(0,.02);
      case 'drawer-close':return check(distance(p,t),cfg.radius+.015);
      case 'drawer-open':return check(distance(p,t),.03);
      case 'faucet-open':return check(distance(shift(p,-.04,0,.03),t),.07);
      case 'hammer':return check(.09-joint('NailSlideJoint'),0,true);
      case 'handle-press':case 'handle-press-side':case 'handle-pull':return axis(2,cfg.radius);
      case 'lever-pull':return check(Math.abs(-joint('LeverAxis')-Math.PI/2),Math.PI/24,false,true,'rad');
      case 'peg-insert-side':return check(distance(site('pegHead'),t,[1,2,2]),.07);
      case 'soccer':return check(distance(p,t),.07);
      case 'stick-pull':{
        const h=site('insertion'),end=site('stick_end');
        return check(distance(h,t),.12,false,end[0]>=h[0]&&Math.abs(end[1]-h[1])<=.04&&Math.abs(end[2]-h[2])<=.06);
      }
      case 'stick-push':return check(distance(shift(site('insertion'),0,.09,0),t),.12,false,
        opening()>0&&p[2]-.01>cfg.stickZ&&touches(cfg.stickGeom,'leftpad_geom')&&touches(cfg.stickGeom,'rightpad_geom'));
      case 'reach':case 'reach-wall':return check(distance(tcp(),t),.05);
      case 'sweep-into':return check(distance(p,t,[1,1,0]),.05);
      case 'window-close':case 'window-open':return axis(0,cfg.radius);
      case 'faucet-close':case 'pick-place-wall':case 'pick-out-of-hole':case 'pick-place':
      case 'plate-slide':case 'plate-slide-side':case 'plate-slide-back':case 'plate-slide-back-side':
      case 'peg-unplug-side':case 'push-wall':case 'push-back':case 'shelf-place':return check(distance(p,t),.07);
      default:throw Error('No success check for '+name);
    }
  }
  reset();
  return {cfg,m,d,reset,step,index,tcp,object,opening,fingerIds,evaluate,dispose(){d.delete();m.delete()}};
}

export {unpackBytes,installModel,read3,limit,distance};
