// RoboPal df5a503, Apache-2.0. Port of the velocity, Cartesian IK and
// joint-impedance path. The IK scratch state never changes the live pose.
function robopalDriver({mj,m,d,cfg,index,site,body,limit,distance}){
  const end=index(1,cfg.end),nv=m.nv,n=7;
  const fingers=cfg.fingers.filter(s=>cfg.fingers.length===2||s.endsWith('_tip'));
  const fingerIds=fingers.map(name=>index(1,name));
  const tcp=()=>site(cfg.tcp);
  const range=cfg.grip[1]-cfg.grip[0];
  // The Rethink position actuators saturate before the command reaches +1.
  // Normalize measured travel only. Preserve the raw upstream command range.
  const travel=Math.min(cfg.grip[1],m.actuator_ctrlrange[2*n+1])-cfg.grip[0];
  const opening=()=>cfg.robot==='Panda'?limit((d.qpos[7]+d.qpos[8])/.08,0,1):
    limit(((d.qpos[7]+d.qpos[8])*.5-cfg.grip[0])/travel,0,1);
  const k=new mj.MjData(m),buffers=[k];
  function buf(n,Cls=mj.DoubleBuffer){
    const v=new Cls(n);buffers.push(v);return v;
  }
  const jp=buf(3*nv),jr=buf(3*nv),quat=buf(4),current=buf(4),dq=buf(3);
  const deriv=buf(9),scratchD=buf(9),rot=buf(9);
  const acc=buf(nv),torque=buf(nv),dx=buf(n),scratch=buf(n*(n+7));
  const hess=buf(n*n),grad=buf(n),lower=buf(n),upper=buf(n),free=buf(n,mj.IntBuffer);
  const dot=(x,y)=>{let s=0;for(let i=0;i<x.length;i++)s+=x[i]*y[i];return s};
  const plus=(x,y)=>x.map((v,i)=>v+y[i]),minus=(x,y)=>x.map((v,i)=>v-y[i]);
  const target=cfg.quat,base=cfg.base;
  quat.GetView().set(target);
  mj.mju_quat2Mat(rot.GetView(),quat.GetView());
  let steps,desired;
  function reset(){
    mj.mj_resetData(m,d);
    for(const [key,v] of Object.entries(cfg.state))if(v.length)d[key].set(v);
    d.time=cfg.time;
    mj.mj_forward(m,d);
    steps=0;desired=cfg.pos.slice();
  }
  // Seven joint variables, three linear and three angular residuals.
  // The last seven residuals penalize departure from the starting posture.
  function inverse(pos,start){
    const residual=x=>{
      k.qpos.set(x,0);
      mj.mj_kinematics(m,k);
      current.GetView().set(k.xquat.subarray(4*end,4*end+4));
      mj.mju_subQuat(dq.GetView(),quat.GetView(),current.GetView());
      const p=Array.from(k.xpos.subarray(3*end,3*end+3));
      return [...minus(minus(p,base),pos),...Array.from(dq.GetView(),v=>.1*v),...minus(x,start).map(v=>.01*v)];
    };
    let x=start.slice(),r=residual(x),mu=0,reductions=0;
    const factor=10**.1;
    function raise(){mu=Math.max(1e-6,mu*factor);reductions=0}
    dx.GetView().fill(0);
    for(let iter=0;iter<100;iter++){
      mj.mj_comPos(m,k);
      mj.mj_jacBody(m,k,jp,jr,end);
      mj.mjd_subQuat(quat.GetView(),current.GetView(),scratchD.GetView(),deriv.GetView());
      const D=deriv.GetView(),R=rot.GetView(),P=jp.GetView(),A=jr.GetView();
      const J=Array.from({length:n},(_,col)=>{
        const v=[P[col],P[nv+col],P[2*nv+col]];
        for(let i=0;i<3;i++){
          let s=0;
          for(let a=0;a<3;a++)for(let b=0;b<3;b++)s+=D[3*a+i]*R[3*b+a]*A[nv*b+col];
          v.push(s*.1);
        }
        for(let i=0;i<n;i++)v.push(i===col?.01:0);
        return v;
      });
      const g=J.map(a=>dot(a,r)),H=J.map(a=>J.map(b=>dot(a,b)));
      grad.GetView().set(g);
      lower.GetView().set(minus(cfg.bounds[0],x));upper.GetView().set(minus(cfg.bounds[1],x));
      const before=dot(r,r)*.5;
      let step,next,res,gain;
      for(;;){
        const h=hess.GetView();
        for(let i=0;i<n;i++){
          h.set(H[i],n*i);
          h[n*i+i]+=mu;
        }
        const freeCount=mj.mju_boxQP(dx.GetView(),scratch.GetView(),free.GetView(),hess.GetView(),grad.GetView(),lower.GetView(),upper.GetView());
        if(freeCount>=0){
          step=Array.from(dx.GetView());next=plus(x,step);res=residual(next);
          gain=before-dot(res,res)*.5;
          if(gain+.01*dot(step,g)>=0)break;
        }
        if(mu>=1e8)return x;
        raise();
      }
      if(Math.hypot(...step)<1e-6)break;
      const prediction=-dot(step,g)-.5*dot(step,H.map(row=>dot(row,step)));
      const ratio=prediction>0?gain/prediction:0;
      if(ratio>.75){
        mu*=(1/factor)**(2**reductions++);
        if(mu<1e-6)mu=0;
      }else if(ratio<.25)raise();
      x=next;r=res;
    }
    return x;
  }
  const points=()=>cfg.goals.map(([kind,source,target])=>[(kind==='body'?body:site)(source),site(target)]);
  function predicate(pairs){
    const errors=pairs.map(([a,b])=>distance(a,b)),flags={};
    cfg.goals.forEach((g,i)=>{flags[g[4]]=(flags[g[4]]??true)&&errors[i]<g[3]});
    return {success:Object.values(flags).every(Boolean),error:Math.max(...errors),errors,flags,
      tolerance:cfg.goals[0][3],strict:true,unit:'m',extra:true,step:steps};
  }
  const evaluate=()=>predicate(points());
  function step(a){
    if(a.length!==4||a.some(x=>!Number.isFinite(x)||Math.abs(x)>1))throw Error('Invalid RoboPal action.');
    desired=desired.map((v,i)=>limit(v+.1*a[i],cfg.lo[i],cfg.hi[i]));
    const start=Array.from(d.qpos.subarray(0,n)),q=inverse(desired,start);
    const acceleration=acc.GetView();
    acceleration.fill(0);
    for(let i=0;i<n;i++)acceleration[i]=80*(q[i]-start[i])-20*d.qvel[i];
    mj.mj_mulM(m,d,torque.GetView(),acc.GetView());
    for(let i=0;i<n;i++)d.ctrl[i]=torque.GetView()[i]+d.qfrc_bias[i];
    d.ctrl.fill((a[3]+1)*range/2+cfg.grip[0],n);
    for(let i=0;i<cfg.steps;i++)mj.mj_step(m,d);
    steps++;
    return evaluate();
  }
  function action(xyz,width){
    const target=xyz?minus(plus(minus(xyz,tcp()),body(cfg.end)),base):desired;
    return [...minus(target,desired).map(v=>limit(v/.1,-1,1)),limit(2*width-1,-1,1)];
  }
  const objects=()=>Object.fromEntries(points().flatMap(([a,b],i)=>[[cfg.goals[i][1],a],[cfg.goals[i][2],b]]));
  reset();
  return {m,d,cfg,index,fingerIds,tcp,object:()=>points()[0][0],objects,opening,reset,step,evaluate,action,predicate,points,
    get horizon(){return steps>=cfg.maxSteps},get gripCommand(){return limit((d.ctrl[7]-cfg.grip[0])/range,0,1)},
    dispose(){for(const item of buffers)item.delete();d.delete();m.delete()}};
}
export {robopalDriver};
