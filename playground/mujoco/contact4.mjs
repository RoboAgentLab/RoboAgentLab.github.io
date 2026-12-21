// Contact Harness, 5827438. A GUI action is a bounded sequence of world
// translations and rotation vectors driving the native Cartesian impedance law.
function contactDriver({mj,m,d,cfg,index,site,limit}){
  const ee=index(6,cfg.tcp),fingerIds=cfg.fingers.map(s=>index(1,s));
  const tcp=()=>site(cfg.tcp);
  const objects=()=>Object.fromEntries(Object.entries(cfg.task.bodies).map(([k,i])=>[k,Array.from(d.xpos.subarray(i*3,i*3+3))]));
  const object=()=>Object.values(objects())[0];
  const opening=()=>cfg.hasGrip?limit((d.qpos[7]-d.qpos[8])/.08,0,1):0;
  const buffers=[3*m.nv,3*m.nv,4,4,4,4,3].map(n=>new mj.DoubleBuffer(n));
  const [jp,jr,measured,inverse,ref,err,rv]=buffers;
  const J=Array.from({length:6},()=>new Float64Array(7));
  const nt=new Float64Array(7),torque=new Float64Array(7);
  const {dt,K,D}=cfg,home=cfg.state.qpos,r=cfg.task;
  let goal,orient,width,grip,ticks,firstHit,okSince,latest;
  function dot(a,b){
    let x=0;
    for(let i=0;i<7;i++)x+=a[i]*b[i];
    return x;
  }
  function rotated(v,R,f=1){
    const a=Math.hypot(...v);
    if(a<1e-14)return R.slice();
    const [x,y,z]=v.map(u=>u/a),s=Math.sin(f*a),c=Math.cos(f*a),b=1-c;
    const M=[c+b*x*x,b*x*y-s*z,b*x*z+s*y,b*x*y+s*z,c+b*y*y,b*y*z-s*x,b*x*z-s*y,b*y*z+s*x,c+b*z*z];
    return R.map((_,i)=>{
      const k=i-i%3,j=i%3;
      return M[k]*R[j]+M[k+1]*R[3+j]+M[k+2]*R[6+j];
    });
  }
  function servo(p,R){
    mj.mj_jacSite(m,d,jp,jr,ee);
    const trans=jp.GetView(),ang=jr.GetView(),u=d.ctrl;
    const q=d.qpos,v=d.qvel,bias=d.qfrc_bias,range=m.actuator_ctrlrange;
    const P=d.site_xpos;
    mj.mju_mat2Quat(measured.GetView(),d.site_xmat.subarray(ee*9,ee*9+9));
    mj.mju_negQuat(inverse.GetView(),measured.GetView());
    mj.mju_mat2Quat(ref.GetView(),Float64Array.from(R));
    mj.mju_mulQuat(err.GetView(),ref.GetView(),inverse.GetView());
    mj.mju_quat2Vel(rv.GetView(),err.GetView(),1);
    for(let j=0;j<7;j++){
      nt[j]=8*(home[j]-q[j])-1.5*v[j];
      torque[j]=bias[j];
    }
    for(let i=0;i<6;i++){
      const k=(i%3)*m.nv,row=J[i];
      row.set((i<3?trans:ang).subarray(k,k+7));
      const e=i<3?p[i]-P[ee*3+i]:rv.GetView()[i-3];
      const force=K[i]*e-D[i]*dot(row,v);
      for(let j=0;j<7;j++)torque[j]+=row[j]*force;
    }
    // Reorthogonalized row basis applies (I − Jᵀ (J⁺)ᵀ) to the
    // posture torque, dropping a dependent direction at singular poses.
    for(let i=0;i<6;i++){
      const row=J[i];
      for(let pass=0;pass<2;pass++)for(let k=0;k<i;k++){
        const w=dot(row,J[k]);
        for(let j=0;j<7;j++)row[j]-=w*J[k][j];
      }
      const length=Math.sqrt(dot(row,row));
      if(length<1e-14){row.fill(0);continue}
      for(let j=0;j<7;j++)row[j]/=length;
      const projection=dot(row,nt);
      for(let j=0;j<7;j++)nt[j]-=projection*row[j];
    }
    for(let j=0;j<7;j++)u[j]=limit(torque[j]+nt[j],range[j*2],range[j*2+1]);
    if(cfg.hasGrip){
      width+=limit(.04*grip-width,-.05*dt,.05*dt);
      u[7]=width;u[8]=-width;
    }
  }
  const term=(op,argument,met,destination=argument)=>({op,argument,destination,met:!!met});
  function contacts(){
    const h=[],list=d.contact;
    try{
      for(let i=0;i<d.ncon;i++){
        const c=list.get(i);
        try{h.push([c.geom1,c.geom2])}finally{c.delete()}
      }
    }finally{list.delete()}
    return h;
  }
  // Wipe's marker test uses the four contact corners, not the TCP.
  const wiped=new Set();
  function wipe(){
    if(!d.ncon)return;
    for(let j=0;j<7;j++){
      const lo=m.jnt_range[2*j],hi=m.jnt_range[2*j+1];
      if(lo!==hi&&!(d.qpos[j]>lo+.1&&d.qpos[j]<hi-.1))return;
    }
    if(contacts().some(([a,b])=>r.arm.includes(a)||r.arm.includes(b)))return;
    const pos=(arr,i)=>[arr[i*3],arr[i*3+1],arr[i*3+2]];
    const points=r.corners.map(i=>pos(d.geom_xpos,i)),origin=points[1];
    const rel=p=>p.map((x,j)=>x-origin[j]);
    const unit=v=>{const size=Math.hypot(...v);return v.map(x=>x/size)};
    const ax=unit(rel(points[0])),ay=unit(rel(points[3]));
    const normal=unit(ax.map((_,i)=>ax[(i+1)%3]*ay[(i+2)%3]-ax[(i+2)%3]*ay[(i+1)%3]));
    const dot3=(p,v)=>p[0]*v[0]+p[1]*v[1]+p[2]*v[2];
    const project=v=>[dot3(v,ax),dot3(v,ay)];
    const rect=[0,1,3,2].map(i=>project(rel(points[i])));
    for(const [body,geom] of r.markers){
      if(wiped.has(geom))continue;
      const v=rel(pos(d.xpos,body)),distance=dot3(v,normal);
      if(!(distance>0&&distance<.02))continue;
      const [x,y]=project(v.map((t,i)=>t-distance*normal[i]));
      if(rect.every(([x0,y0],i)=>{
        const [x1,y1]=rect[(i+1)%4];
        return (x1-x0)*(y-y0)-(x-x0)*(y1-y0)<0;
      }))wiped.add(geom);
    }
  }
  // Pivot tests the force and velocity at each 2 ms tick. The stricter
  // diagnostic for peak force is separate from the main success criterion.
  let stillSince,peakForce;
  const force=new mj.DoubleBuffer(6);
  buffers.push(force);
  function pivotTick(){
    const list=d.contact,box=r.bodies.box;
    let f=0;
    try{
      for(let i=0;i<d.ncon;i++){
        const c=list.get(i);
        try{
          const a=m.geom_bodyid[c.geom1],b=m.geom_bodyid[c.geom2];
          if((a===box&&r.robot.includes(b))||(b===box&&r.robot.includes(a))){
            const v=force.GetView();
            mj.mj_contactForce(m,d,i,v);
            f+=Math.hypot(v[0],v[1],v[2]);
          }
        }finally{c.delete()}
      }
    }finally{list.delete()}
    peakForce=Math.max(f,peakForce);
    const v=d.qvel,i=r.dof;
    const still=f<=1e-6&&Math.hypot(v[i],v[i+1],v[i+2])<.01&&Math.hypot(v[i+3],v[i+4],v[i+5])<.2;
    stillSince=still?stillSince??d.time:null;
  }
  function pivotConditions(){
    const b=r.bodies.box,T=d.xmat,P=d.xpos;
    const proj=i=>r.size.reduce((s,len,j)=>s+.5*len*Math.abs(T[9*b+3*i+j]),0);
    const angle=Math.acos(limit(Math.abs(T[9*b+8]),0,1))*180/Math.PI;
    return [term('stand','box ≥ 80°',angle>=80),term('rest','on table',P[3*b+2]-proj(2)<r.table+.004),
      term('approach','wall ≤ 3 cm',r.face-(P[3*b]+proj(0))<=.03),
      term('still','2 s',stillSince!==null&&d.time-stillSince>=2)];
  }
  function conditions(){
    if(cfg.kind==='pivot')return pivotConditions();
    if(cfg.kind==='wipe')return [term('clean',wiped.size+'/'+r.markers.length+' marks',wiped.size===r.markers.length)];
    if(['stack','place'].includes(cfg.kind)){
      const pairs=contacts(),stack=cfg.kind==='stack';
      const touch=(a,b)=>pairs.some(([x,y])=>(a.includes(x)&&b.includes(y))||(b.includes(x)&&a.includes(y)));
      const [a,b]=Object.values(objects()),held=r.pads.every(p=>touch(r.a,p));
      const item=stack?'red cube':'bowl',target=stack?'green cube':'plate';
      return [term('lift',item,a[2]>(stack?r.table+.04:b[2])),
        term('touch',item,touch(r.a,r.b),target),term('release',item,!held),
        ...stack?[]:[term('center',item,Math.hypot(a[0]-b[0],a[1]-b[1])<.06,target)]];
    }
    throw Error('Unknown contact task.');
  }
  function check(){
    const terms=conditions(),time=ticks*dt;
    if(r.hold){
      okSince=terms.every(x=>x.met)?okSince??time:null;
      terms.push(term('stable',r.hold+' s',okSince!==null&&time-okSince>=r.hold));
    }
    const success=terms.every(x=>x.met);
    latest={terms,success,time,...cfg.kind==='pivot'?{peakForce,strictSuccess:success&&peakForce<=14}:{}};
    if(success&&!firstHit)firstHit=latest;
  }
  function reset(){
    mj.mj_resetData(m,d);
    for(const [k,a] of Object.entries(cfg.state))if(a.length)d[k].set(a);
    d.time=cfg.time;
    mj.mj_forward(m,d);
    goal=cfg.target0.slice(); orient=cfg.R0.slice();ticks=0;grip=cfg.grip;
    wiped.clear();stillSince=null;peakForce=0;
    width=cfg.hasGrip?d.qpos[7]:0;okSince=firstHit=null;
    check();
  }
  function plan(xyz,rot,opening){
    const delta=goal.map((v,i)=>xyz?xyz[i]-v:0),distance=Math.hypot(...delta);
    const a=Math.hypot(...rot),n=Math.ceil(Math.max(1,distance/.022,a/.16));
    if(distance>.75)throw Error('Choose a point closer to the tool.');
    // Each waypoint stays inside the upstream 5 cm / 30 degree bound.
    const motion=Math.max(25,Math.ceil(distance/.18/dt/n),Math.ceil(a/1.2/dt/n));
    const count=Math.max(2,Math.ceil((Math.abs(opening-width/.04)*.8+.12-dt*motion*n)/.2));
    const segment=[...delta.map(x=>x/n),...rot.map(x=>x/n),opening,motion];
    const pause=[0,0,0,0,0,0,opening,100];
    return [...Array(n).fill(segment),...Array(count).fill(pause)];
  }
  function streamed(xyz,opening){
    const delta=goal.map((v,i)=>xyz[i]-v),size=Math.hypot(...delta);
    return [...delta.map(x=>x/Math.max(1,size/.049)),0,0,0,opening,25];
  }
  function settling(){
    if(firstHit)return false;
    if(r.hold)return okSince!==null;
    if(cfg.kind==='pivot')return pivotConditions().slice(0,3).every(t=>t.met);
    return false;
  }
  function checkWarnings(){
    const list=d.warning;
    try{
      for(let i=0;i<8;i++){
        const w=list.get(i);
        try{if(w.number)throw Error('MuJoCo warning. Reset the trial.')}finally{w.delete()}
      }
    }finally{list.delete()}
  }
  function step(a){
    if(firstHit)throw Error('Contact task ended.');
    if(a.length!==8||a.some(v=>!Number.isFinite(v))||Math.hypot(...a.slice(0,3))>.05||
       Math.hypot(...a.slice(3,6))>Math.PI/6||a[6]<0||a[6]>1||!Number.isInteger(a[7])||a[7]<1||a[7]>500)
      throw Error('Invalid impedance target.');
    const rot=a.slice(3,6),n=a[7];
    grip=a[6];
    for(let i=1;i<=n;i++){
      const f=i/n;
      servo(goal.map((v,j)=>v+f*a[j]),rotated(rot,orient,f));
      for(let sub=0;sub<cfg.substeps;sub++)mj.mj_step(m,d);
      ticks++;
      if(cfg.kind==='pivot')pivotTick();
      if(ticks%10===0){
        if(cfg.kind==='wipe')wipe();
        check();
        if(firstHit)break;
      }
    }
    checkWarnings();
    if(!Number.isFinite(d.qpos[0]))throw Error('Unstable simulation. Reset this attempt.');
    goal=goal.map((x,j)=>x+a[j]);orient=rotated(rot,orient);
    return latest;
  }
  reset();
  return {m,d,cfg,index,fingerIds,tcp,object,objects,opening,reset,step,wiped,conditions,plan,streamed,settling,
    evaluate:()=>firstHit||latest,get firstHit(){return firstHit},get gripCommand(){return grip},
    get reference(){return goal.slice()},get ticks(){return ticks},
    dispose(){for(const b of buffers)b.delete();d.delete();m.delete()}};
}
export {contactDriver};
