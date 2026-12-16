// SO101-Nexus 0.12.1, default pd_joint_pos action. The gripper has one
// moving jaw. Its angle and the TCP are distinct from a symmetric Panda.
function nexusDriver({mj,m,d,cfg,index,site,limit,distance}){
  const r=cfg.rule, force=new mj.DoubleBuffer(6), disc=r.kind==='place-v2';
  const fingerIds=cfg.fingers.map(n=>index(1,n));
  // Native reset returns the last sample from its settling steps.
  const tcp=()=>steps===0&&cfg.initialTCP?[...cfg.initialTCP]:site(cfg.tcp);
  const object=()=>Array.from(d.qpos.slice(6,9));
  const goal=()=>r.goal!=null?Array.from(d.xpos.slice(3*r.goal,3*r.goal+3)):Array.from(d.qpos.slice(13,16));
  const objects=()=>r.goal!=null?{cube:object(),goal:goal()}:r.kind==='stack'?{red:object(),blue:goal()}:{cube:object()};
  const span=cfg.high[5]-cfg.low[5];
  const fraction=q=>limit((q-cfg.low[5])/span,0,1);
  const opening=()=>fraction(d.qpos[5]);
  let firstHit,steps,dwell;
  function reset(){
    mj.mj_resetData(m,d);
    for(const [k,v] of Object.entries(cfg.state))if(v.length)d[k].set(v);
    d.time=cfg.time;
    mj.mj_forward(m,d);
    steps=0;dwell=0;firstHit=null;
  }
  function contacts(){
    const all=d.contact,fixed=[0,0,0],moving=[0,0,0];
    let table=0,robot=0,other=0;
    try{
      for(let i=0;i<d.ncon;i++){
        const c=all.get(i);
        try{
          const first=c.geom1===r.obj;
          if(first===(c.geom2===r.obj))continue;
          const id=first?c.geom2:c.geom1, sign=first?-1:1;
          mj.mj_contactForce(m,d,i,force);
          const f=force.GetView(),R=c.frame;
          const vector=r.gripper.includes(id)?fixed:r.jaw.includes(id)?moving:null;
          if(vector&&Math.abs(f[0])>=r.force){
            for(let j=0;j<3;j++)vector[j]+=sign*Math.abs(f[0])*R[j];
          }
          if(!disc)continue;
          if(id===r.floor)table+=sign*(R[2]*f[0]+R[5]*f[1]+R[8]*f[2]);
          else if(r.robotGeoms.includes(id))robot+=Math.hypot(f[0],f[1],f[2]);
          else if(id!==r.disc)other+=Math.hypot(f[0],f[1],f[2]);
        }finally{c.delete()}
      }
    }finally{all.delete()}
    const dot=fixed.reduce((sum,v,i)=>sum+v*moving[i],0);
    const grasped=dot/(Math.max(1e-9,Math.hypot(...fixed))*Math.max(1e-9,Math.hypot(...moving)))<=-r.opposing;
    if(!disc)return {grasped};
    mj.mj_objectVelocity(m,d,1,r.body,force,0);
    const velocity=force.GetView(),tolerance=Math.max(r.eps,r.relative*r.weight);
    const still=Math.hypot(...velocity.slice(0,3))<=r.ang&&Math.hypot(...velocity.slice(3))<=r.lin;
    const qualified=still&&table>=r.minLoad*r.weight&&robot<=tolerance&&other<=tolerance;
    return {grasped,qualified,still,table,robot,other};
  }
  function evaluate(){
    const contact=contacts(),a=object(),terms=[];
    const check=(op,argument,met,destination=argument)=>terms.push({op,argument,destination,met});
    const armStill=()=>d.qvel.slice(0,5).every(v=>Math.abs(v)<r.speed);
    const still=()=>Math.hypot(...d.qvel.slice(6,9))<=r.lin&&Math.hypot(...d.qvel.slice(9,12))<=r.ang;
    const xy=b=>Math.hypot(b[0]-goal()[0],b[1]-goal()[1]);
    switch(r.kind){
      case 'touch':
        check('reach','red cube',distance(a,tcp())<r.radius);
        break;
      case 'lift':case 'return':
        check('grasp','red cube',contact.grasped);
        check('lift','red cube',a[2]-r.z0>r.lift,'over 5 cm');
        if(r.kind==='return'){
          check('return','joints 1–5',r.rest.every((v,i)=>Math.abs(d.qpos[i]*180/Math.PI-v)<=r.tolerance),'initial angles ±5°');
          check('steady','arm',armStill());
        }
        break;
      case 'stack':
        check('stack','red cube',xy(a)<=Math.SQRT2*r.half+r.margin&&Math.abs(a[2]-goal()[2]-2*r.half)<=r.margin,'blue cube');
        check('steady','arm',armStill());
        check('release','red cube',!contact.grasped);
        check('steady','red cube',still());
        break;
      case 'place-v1':
        check('place','red cube',xy(a)<=r.radius&&a[2]<r.ceiling,'target center');
        check('release','red cube',!contact.grasped);
        check('steady','red cube',still());
        break;
      case 'place-v2':
        // The projected silhouette of the exported centered box is centrally
        // symmetric. Its area centroid equals its projected center.
        check('place','red cube',xy(d.xpos.slice(3*r.body,3*r.body+3))<=r.radius,'blue disc');
        check('rest','red cube',contact.qualified&&dwell>=r.dwell,'table alone for 0.2 s');
        break;
      default:throw Error('Unknown SO101-Nexus task.');
    }
    return {success:terms.every(t=>t.met),terms,step:steps,...contact,...(disc?{dwell}:{})};
  }
  function step(raw){
    if(firstHit)throw Error('This episode has ended.');
    if(raw.length!==6||!raw.every(Number.isFinite))throw Error('Invalid SO-101 joint action.');
    d.ctrl.set(raw.map((v,i)=>Math.fround(limit(v,cfg.low[i],cfg.high[i]))));
    for(let i=0;i<cfg.steps;i++){
      mj.mj_step(m,d);
      if(disc)dwell=contacts().qualified?dwell+cfg.dt:0;
    }
    if(disc)mj.mj_forward(m,d);
    steps++;
    const result=evaluate();
    if(result.success)firstHit=result;
    return result;
  }
  // Inverse kinematics for this 5-axis chain. Measure link vectors from a
  // separate scratch model state. Never teleport the simulated arm or cube.
  function solver(roll){
    const scratch=new mj.MjData(m);
    let base,shoulder,upper,lower,tool;
    try{
      scratch.qpos.fill(0,0,5);scratch.qpos[4]=roll;
      mj.mj_forward(m,scratch);
      const anchor=j=>Array.from(scratch.xanchor.slice(j*3,j*3+3));
      const delta=(a,b)=>a.map((x,i)=>x-b[i]);
      base=anchor(0);shoulder=anchor(1);
      upper=delta(anchor(2),shoulder);lower=delta(anchor(3),anchor(2));
      const i=3*index(6,cfg.tcp);
      tool=delta(Array.from(scratch.site_xpos.slice(i,i+3)),anchor(3));
    }finally{scratch.delete()}
    const a=Math.atan2(upper[2],upper[0]),b=Math.atan2(lower[2],lower[0]);
    const l=Math.hypot(upper[0],upper[2]),k=Math.hypot(lower[0],lower[2]);
    const side=shoulder[1]+tool[1]-base[1];
    return (p,pitch)=>{
      const dx=p[0]-base[0],dy=p[1]-base[1];
      const radius=Math.sqrt(Math.max(0,dx*dx+dy*dy-side*side));
      const pan=Math.atan2(side,radius)-Math.atan2(dy,dx);
      const x=radius-(shoulder[0]-base[0])-tool[0]*Math.cos(pitch)-tool[2]*Math.sin(pitch);
      const z=p[2]-shoulder[2]+tool[0]*Math.sin(pitch)-tool[2]*Math.cos(pitch);
      const flex=Math.acos(limit((x*x+z*z-l*l-k*k)/(2*l*k),-1,1));
      const q1=a-Math.atan2(z,x)-Math.atan2(k*Math.sin(flex),l+k*Math.cos(flex));
      const q2=b-a+flex;
      const q=[pan,q1,q2,pitch-q1-q2,roll];
      const clipped=q.map((v,i)=>limit(v,cfg.low[i],cfg.high[i]));
      const radiusError=Math.max(0,Math.hypot(x,z)-l-k,Math.abs(l-k)-Math.hypot(x,z));
      return {q:clipped,error:radiusError+.2*distance5(q,clipped)};
    };
  }
  const distance5=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  function inverse(p,roll){
    const solve=solver(roll);
    // Prefer a top-down pinch. At the edge of the workspace, relax pitch
    // before sacrificing position. The wrist roll stays under user control.
    const reach=Math.hypot(p[0]-.039,p[1]);
    const pitch=limit(1.57-3.6*Math.max(0,reach-.245)-1.4*Math.max(0,p[2]-.04),.2,1.57);
    // The folded home posture also reaches many close-in targets. Use the
    // nearest such posture at short reach, where vertical IK would flip the elbow.
    if(reach<.235){
      const rest=cfg.state.ctrl.slice(0,5),blend=limit((reach-.2)/.035,0,1);
      let score=Infinity,result;
      for(let i=0;i<=158;i++){
        const tilt=i*.01;
        const {q,error}=solve(p,tilt);
        const cost=error*1e5+(1-blend)*distance5(q,rest)+blend*Math.abs(tilt-pitch);
        if(cost<score){score=cost;result=q}
      }
      return result;
    }
    let best=solve(p,pitch);
    if(best.error>1e-5){
      for(let n=1;n<=140;n++){
        for(const sign of [-1,1]){
          const candidate=solve(p,pitch+sign*n*.012);
          if(candidate.error<best.error)best=candidate;
        }
        if(best.error<=1e-5)break;
      }
    }
    return best.q;
  }
  function plan({xyz,joints,opening}){
    const start=Array.from(d.ctrl);
    const target=joints?[...joints]:xyz?inverse(xyz,start[4]):start.slice(0,5);
    target.push(cfg.low[5]+opening*span);
    const count=Math.max(1,Math.ceil(Math.max(...target.map((x,i)=>Math.abs(x-start[i])/(i===5?.085:.04)))));
    // Send only float32 joint-position actions, even for GUI waypoints.
    // Let go long enough to observe support forces and settling on the table.
    const settle=disc&&opening>.5?20:12;
    return Array.from({length:count+settle},(_,j)=>target.map((x,i)=>
      Math.fround(limit(start[i]+(x-start[i])*Math.min(1,(j+1)/count),cfg.low[i],cfg.high[i]))));
  }
  reset();
  return {m,d,cfg,index,fingerIds,tcp,object,objects,opening,reset,step,evaluate,plan,
    get firstHit(){return firstHit},get horizon(){return steps>=cfg.maxSteps},
    get gripCommand(){return fraction(d.ctrl[5])},
    dispose(){force.delete();d.delete();m.delete()}};
}
export {nexusDriver};
