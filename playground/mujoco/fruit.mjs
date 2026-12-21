// Fruit Gym 397abec (emlynw, MIT). Browser implementation of the released
// PickStrawbEnv and PickMultiStrawbEnv action, arm servo and grasp checks.
function fruitDriver({mj,m,d,cfg,index,site,body,limit,distance}){
  const multi=cfg.kind==='multi',ee=index(6,'pinch');
  const fingerIds=cfg.fingers.map(name=>index(1,name));
  const inner=['left_finger_inner','right_finger_inner'].map(name=>index(5,name));
  const tcp=()=>site('long_pinch'),opening=()=>limit((d.qpos[7]+d.qpos[8])/(2*cfg.gripMax),0,1);
  const berry=i=>{
    const k=m.sensor_adr[index(20,'block'+i+'_pos')];
    return Array.from(d.sensordata.subarray(k,k+3));
  };
  // Named-object interfaces can address a physical stem. This is the
  // current geom center, not a solved grasp pose or a future prediction.
  const object=()=>berry(cfg.ripe[0]);
  const objects=()=>Object.fromEntries([...ripe].map(i=>{
    const k=3*index(5,'stem'+i);
    return ['stem '+i,Array.from(d.geom_xpos.subarray(k,k+3))];
  }));
  const removed=cfg.ripe.flatMap(i=>cfg.remove[i].map(g=>[g,m.geom_group[g],m.geom_contype[g],m.geom_conaffinity[g]]));
  const buffers=[3*m.nv,3*m.nv,4].map(n=>new mj.DoubleBuffer(n));
  const [jp,jr,measured]=buffers;
  const lo=[-2.75,-1.58,-2.75,-2.99,-2.75,-.11,-2.75],hi=[2.75,1.58,2.75,-.15,2.75,3.66,2.75];
  const src=m.sensor_adr[index(20,'pinch_quat')];
  let steps,lastGrip,closed,firstHit,latest,ripe,picked;
  const pending=new Map();
  const unit=q=>{const n=Math.hypot(...q);return q.map(x=>x/n)};
  const inv=([w,x,y,z])=>[w,-x,-y,-z];
  function mul([w,x,y,z],[a,b,c,t]){
    return [w*a-x*b-y*c-z*t,w*b+x*a+y*t-z*c,w*c+y*a+z*b-x*t,w*t+z*a+x*c-y*b];
  }
  const rotate=(q,v)=>mul(mul(q,[0,...v]),inv(q)).slice(1);
  function rotation([x,y,z]){
    const cx=Math.cos(x/2),cy=Math.cos(y/2),cz=Math.cos(z/2);
    const sx=Math.sin(x/2),sy=Math.sin(y/2),sz=Math.sin(z/2);
    return [cx*cy*cz+sx*sy*sz,sx*cy*cz-cx*sy*sz,cx*sy*cz+sx*cy*sz,cx*cy*sz-sx*sy*cz];
  }
  function euler([w,x,y,z]){
    return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y)),Math.asin(limit(2*(w*y-z*x),-1,1)),
            Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))];
  }
  const orientation=()=>unit(Array.from(d.sensordata.subarray(src,src+4)));
  function bounded(q){
    const a=euler(unit(mul(inv(cfg.q0),q))).map((v,j)=>limit(v,cfg.rpyBounds[0][j],cfg.rpyBounds[1][j]));
    return unit(mul(cfg.q0,rotation(a)));
  }
  function reset(){
    for(const [i,g,c,a] of removed){
      m.geom_group[i]=g;m.geom_contype[i]=c;m.geom_conaffinity[i]=a;
    }
    mj.mj_resetData(m,d);
    for(const [key,v] of Object.entries(cfg.state))if(v.length)d[key].set(v);
    d.time=cfg.time;
    mj.mj_step(m,d);
    steps=lastGrip=picked=0;closed=false;firstHit=null;ripe=new Set(cfg.ripe);pending.clear();
    latest=check(false);
    if(latest.success)throw Error('Fruit Gym started solved.');
  }
  // The arm uses a Cartesian PD wrench, joint posture correction and torque
  // slew limits, including the upstream joint-1 gain and damping factors.
  const F=new Float64Array(6);
  function servo(){
    mj.mj_jacSite(m,d,jp,jr,ee);
    const J=jp.GetView(),W=jr.GetView(),nv=m.nv,v=d.qvel,q=d.qpos;
    const P=d.site_xpos,goal=d.mocap_pos;
    const measuredQ=measured.GetView();
    mj.mju_mat2Quat(measuredQ,d.site_xmat.subarray(9*ee,9*ee+9));
    const err=unit(mul(measuredQ,inv(d.mocap_quat)));
    const norm=Math.hypot(err[1],err[2],err[3]);
    const scale=norm<5e-11?0:(err[0]<0?-2:2)*Math.atan2(norm,Math.abs(err[0]))/norm;
    for(let i=0;i<3;i++){
      let dx=0,w=0;
      for(let j=0;j<7;j++){
        dx+=J[nv*i+j]*v[j];w+=W[nv*i+j]*v[j];
      }
      F[i]=2000*limit(goal[i]-P[3*ee+i],-.01,.01)-89*dx;
      F[i+3]=-150*limit(err[i+1]*scale,-.03,.03)-6*w;
    }
    const u=d.ctrl,bias=d.qfrc_bias,prev=d.qfrc_actuator;
    for(let j=0;j<7;j++){
      let tau=0;
      for(let i=0;i<3;i++)tau+=J[nv*i+j]*F[i]+W[nv*i+j]*F[i+3];
      tau+=.5*(cfg.home[j]-q[j])*(j===0?10:1)-1.414*v[j]*(j===0?2*Math.sqrt(10):1);
      if((q[j]>=hi[j]&&tau>0)||(q[j]<=lo[j]&&tau<0))tau=0;
      u[j]=prev[j]+limit(tau+bias[j]-prev[j],-1,1);
    }
  }
  function check(update){
    const good=[false,false],bad=[false,false],list=d.contact;
    const exempt=new Set([...ripe].map(i=>String.fromCharCode(96+i)+'G3'));
    let bothGood=false,bothBad=false,target=null;
    try{
      for(let i=0;i<d.ncon;i++){
        const c=list.get(i);
        try{
          for(let j=0;j<2;j++){
            const other=c.geom1===inner[j]?c.geom2:c.geom2===inner[j]?c.geom1:-1;
            if(other<0||other===inner[1-j])continue;
            const name=cfg.geomNames[other];
            if(exempt.has(name))continue;
            const n=/^stem[0-9]+$/.test(name)?Number(name.slice(4)):null;
            if(n!=null&&ripe.has(n)){
              good[j]=true;
              target=(j===1&&target!=null&&target!==n)?null:n;
            }else if(!multi||!name.startsWith('stem')||n!=null){
              bad[j]=true;
              if(!multi)good[j]=false;
            }
          }
          if(!multi){
            bothGood||=good[0]&&good[1];bothBad||=bad[0]&&bad[1];
          }
        }finally{c.delete()}
      }
    }finally{list.delete()}
    if(multi){bothGood=good[0]&&good[1];bothBad=bad[0]&&bad[1]}
    const n=target??ripe.values().next().value;
    const drift=n==null?0:distance(berry(n),cfg.origin[n]);
    const valid=bothGood&&!bothBad&&target!=null&&drift<.05;
    if(multi&&valid&&update&&!pending.has(n)){
      pending.set(n,cfg.delay);picked++;
    }
    const success=multi?ripe.size===0:valid;
    const info={success,step:steps,contact:bothGood,bad:bothBad,stem:target,error:drift,
                unit:'m',tolerance:.05,strict:true,extra:bothGood&&!bothBad,picked:multi?picked:+valid,
                count:cfg.ripe.length};
    // Native reward is evaluated before the scheduled disappearance. The
    // success signal for the last picked berry arrives on the next action.
    if(multi&&update)for(const [id,count] of pending){
      if(count>1){pending.set(id,count-1);continue}
      for(const g of cfg.remove[id]){
        m.geom_group[g]=3;m.geom_contype[g]=0;m.geom_conaffinity[g]=0;
      }
      ripe.delete(id);pending.delete(id);
    }
    return info;
  }
  function step(input){
    if(firstHit||steps>=cfg.maxSteps)throw Error('This attempt has ended. Submit or reset.');
    if(input.length!==7||!Array.from(input).every(Number.isFinite))throw Error('Expected a seven-axis Fruit Gym action.');
    const a=Array.from(input,x=>Math.fround(limit(x,-1,1))),q=orientation(),p=site('pinch');
    const dx=rotate(q,[a[2],a[1],a[0]].map(x=>Math.fround(x*cfg.posScale)));
    const dr=a.slice(3,6).map(x=>Math.fround(x*cfg.rotScale));
    d.mocap_pos.set(p.map((v,j)=>limit(v+dx[j],cfg.xyzBounds[0][j],cfg.xyzBounds[1][j])));
    d.mocap_quat.set(bounded(mul(rotation(dr),q)));
    if(d.time-lastGrip>=cfg.gripDelay&&((!closed&&a[6]>cfg.gripThreshold)||(closed&&a[6]<-cfg.gripThreshold))){
      closed=!closed;lastGrip=d.time;d.ctrl[7]=closed?cfg.gripMin:cfg.gripMax;
    }
    for(let sub=0;sub<cfg.steps;sub++){servo();mj.mj_step(m,d)}
    if(!Number.isFinite(d.qpos[0]))throw Error('Unstable Fruit Gym simulation.');
    steps++;
    latest=check(true);
    if(latest.success)firstHit=latest;
    return latest;
  }
  // Convert the operator's world-space tip displacement to the native tool
  // frame. The UI never receives or uses a goal pose to generate actions.
  function plan(xyz,rpy,opening){
    const target=bounded(mul(rotation(rpy),orientation()));
    const values=()=>{
      const q=orientation(),p=tcp();
      return [rotate(inv(q),xyz.map((v,j)=>v-p[j])),euler(unit(mul(target,inv(q))))];
    };
    const action=()=>{
      const [local,delta]=values();
      return [...local.reverse().map(v=>v/cfg.posScale),...delta.map(v=>v/cfg.rotScale),
        opening<.5?1:-1].map(v=>Math.fround(limit(v,-1,1)));
    };
    const arrived=()=>{
      const [local,delta]=values();
      return Math.hypot(...local)<.00045&&Math.hypot(...delta)<.002&&closed===(opening<.5);
    };
    return {action,arrived};
  }
  reset();
  return {m,d,cfg,index,tcp,object,objects,fingerIds,opening,plan,reset,step,
          evaluate:()=>firstHit||latest,get firstHit(){return firstHit},
          get gripCommand(){return closed?0:1},get remaining(){return [...ripe]},
          get horizon(){return steps>=cfg.maxSteps&&!firstHit},
          dispose(){for(const b of buffers)b.delete();d.delete();m.delete()}};
}
export {fruitDriver};
