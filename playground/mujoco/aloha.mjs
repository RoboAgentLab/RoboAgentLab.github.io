// Fixed reset, 14 follower commands in the order of AlohaTask.action_spec.
// Only step() advances the live state. Inverse kinematics uses a private copy.
function alohaDriver({mj,m,d,cfg,index,limit}){
  const read=(arr,i)=>[arr[3*i],arr[3*i+1],arr[3*i+2]];
  const tcp=(i=0,data=d)=>read(data.site_xpos,cfg.tips[i]);
  const object=()=>read(d.xpos,cfg.judge.body);
  const fingerIds=cfg.fingers.flat(),grip=cfg.gripPos;
  const opening=(i=0)=>limit(((d.qpos[8*i+6]+d.qpos[8*i+7])*.5-grip[0])/(grip[1]-grip[0]),0,1);
  let firstHit,latest,count,last;
  // Store rigid oriented boxes relative to the object once at export. Rebuild
  // their world coordinates at each step using the current body transforms.
  const rule=cfg.judge;
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const columns=r=>[0,1,2].map(k=>r.map(row=>row[k]));
  function box(local,body){
    const origin=read(d.xpos,body);
    const rows=[0,1,2].map(j=>read(d.xmat,body*3+j));
    const c=origin.map((v,i)=>v+dot(rows[i],local.c));
    const axes=columns(local.r).map(axis=>rows.map(row=>dot(row,axis)));
    return {c,axes,h:local.h};
  }
  function overlap(a,b){
    // Match oobb_utils.overlap_oobb_oobb: only the six face normals
    // are tested, and touching intervals count as overlapping.
    const v=a.c.map((n,j)=>n-b.c[j]);
    const radius=(o,t)=>o.axes.reduce((x,z,i)=>x+o.h[i]*Math.abs(dot(z,t)),0);
    return [...a.axes,...b.axes].every(t=>Math.abs(dot(t,v))<=radius(a,t)+radius(b,t));
  }
  function contacts(){
    const list=d.contact,out=[];
    try{
      for(let k=0;k<d.ncon;k++){
        const c=list.get(k);
        try{out.push([c.geom1,c.geom2])}finally{c.delete()}
      }
    }finally{list.delete()}
    return (a,b)=>out.some(([u,v])=>a.includes(u)&&b.includes(v)||a.includes(v)&&b.includes(u));
  }
  // DesktopWrapHeadphone measures in the inertial frame of the
  // headphone body. The wire has flex edges and no rigid collision geoms.
  function cableStatus(j){
    const o=read(d.xipos,j.body);
    const lifted=o[2]>=j.threshold;
    const hit=[false,false,false];
    if(lifted){
      const apply=(r,v)=>r.map(row=>dot(row,v));
      const orient=(r,m)=>columns(m).map(col=>apply(r,col));
      const h=[0,1,2].map(i=>read(d.ximat,j.body*3+i));
      const axes=columns(orient(h,j.offset));
      const edgeBox=([i,k])=>{
        const p=read(d.flexvert_xpos,i),q=read(d.flexvert_xpos,k);
        const v=q.map((x,l)=>x-p[l]),length=Math.hypot(...v);
        const [x,y,z]=length?v.map(t=>t/length):[0,0,1];
        const f=1+z,r=j.radius;
        // Shortest rotation from the Z axis, with the same antipodal
        // branch as the task's native edge-box constructor.
        const a=z<-.999999?[[1,0,0],[0,-1,0],[0,0,-1]]:
          [[1-x*x/f,-x*y/f,-x],[-x*y/f,1-y*y/f,-y],[x,y,z]];
        return {c:p.map((x,l)=>(x+q[l])*.5),axes:a,h:[r,r,r+length/2]};
      };
      const edges=j.edges.map(edgeBox);
      j.zones.forEach((zone,k)=>{
        hit[k]=zone.some(local=>{
          const c=apply(axes,local.c).map((v,i)=>v+o[i]);
          const target={c,axes:orient(axes,local.r),h:local.h};
          return edges.some(edge=>overlap(edge,target));
        });
      });
    }
    return {height:o[2],lifted,hit};
  }

  const corners=()=>rule.corners.map(i=>read(d.xipos,i));
  function objects(){
    if(rule.kind==='wrap'){
      return {headphones:read(d.xipos,rule.body),cableEnd:read(d.flexvert_xpos,rule.edges.at(-1)[1])};
    }
    if(rule.kind==='fold'){
      const [nearLeft,farLeft,nearRight,farRight]=corners();
      return {nearLeft,farLeft,nearRight,farRight};
    }
    if(rule.kind==='letters'){
      const entries=Object.entries(rule.letters).flatMap(([k,items])=>items.map(({body},i)=>
        [items.length>1?k+(i+1):k,read(d.xpos,body)]));
      return Object.fromEntries(entries);
    }
    if(!rule.dest)throw Error('Missing placement target.');
    const pos=read(d.xpos,rule.dest);
    const goals=rule.kind==='overlap'?rule.target.map(t=>box(t,rule.dest).c):[pos];
    const goal=pos.map((_,i)=>goals.reduce((v,g)=>v+g[i],0)/goals.length);
    return {object:object(),[rule.kind==='marker'?'cap':'goal']:goal};
  }
  function objectVerdict(){
    const j=rule;
    let speed=0,still=true,ok=false,details={};
    if(j.kind==='wrap'){
      details=cableStatus(j);
      ok=details.lifted&&details.hit.every(Boolean);
    }else if(j.kind==='fold'){
      const [a,b,c,d]=corners();
      const gap=(x,y)=>Math.hypot(...x.map((v,i)=>v-y[i]));
      const left=gap(a,b),right=gap(c,d);
      ok=left<j.threshold&&right<j.threshold;
      details={left,right};
    }else if(j.kind==='letters'){
      const goal={...j.target,axes:columns(j.target.r)};
      const present=Object.keys(j.letters).filter(k=>j.letters[k].some(item=>
        item.boxes.some(t=>overlap(box(t,item.body),goal))));
      ok=j.required.every(k=>present.includes(k))&&present.every(k=>j.required.includes(k));
      details={present};
    }else if(j.kind==='marker'){
      const touching=contacts();
      const base=read(d.qpos.subarray(j.q[0]),0);
      const separation=Math.max(...j.q.slice(1).map(k=>Math.hypot(...base.map((v,i)=>v-d.qpos[k+i]))));
      const clear=j.parts.every(part=>touching(part,j.table)&&!touching(part,j.hands));
      // get_velocity() returns a pair (linear, angular). The pinned
      // MarkerRemoveLid implementation takes the norm of this whole pair.
      speed=Math.max(...j.v.map(k=>Math.hypot(...d.qvel.subarray(k,k+6))));
      still=speed<=j.tol;
      ok=clear&&separation>j.threshold;
      details={clear,separation};
    }else{
      speed=Math.max(...j.v.flatMap(i=>read(d.qvel.subarray(i),0).map(Math.abs)));
      still=speed<j.tol;
      if(j.kind==='overlap'){
        const parts=j.item.boxes.map(t=>box(t,j.item.body));
        ok=j.target.every(t=>{
          const region=box(t,j.dest);
          return parts.some(o=>overlap(o,region));
        });
      }else if(j.kind==='rack'||j.kind==='contact'){
        const hit=contacts()(j.a,j.b);
        ok=hit;
        details={contact:hit};
        if(j.kind==='rack'){
          const [a,b]=j.q;
          const centered=!j.center||Math.max(Math.abs(d.qpos[b]),Math.abs(d.qpos[b+1]))<=.1;
          ok=hit&&d.qpos[a+2]>d.qpos[b+2]+.02&&centered;
        }
      }else throw Error('Unknown ALOHA objective');
    }
    return {step:count,kind:j.kind,success:ok&&still,ok,still,speed,...details};
  }

  function verdict(){
    if(rule.kind!=='joint')return objectVerdict();
    const j=cfg.judge;
    const speed=Math.max(...j.v.flatMap(i=>read(d.qvel.subarray(i),0).map(Math.abs)));
    const still=speed<j.tol;
    const x=d.qpos[j.pos];
    const ok=x>j.threshold;
    return {success:ok&&still,step:count,still,speed,value:x,threshold:j.threshold,ok,
            error:Math.max(0,j.threshold-x),tolerance:0,unit:cfg.native==='DrawerOpen'?'m':'rad',extra:still};
  }
  function reset(){
    mj.mj_resetData(m,d);
    d.time=cfg.time;
    for(const [key,value] of Object.entries(cfg.state))d[key].set(value);
    mj.mj_forward(m,d);
    count=0;last=cfg.home.slice();firstHit=null;
    latest=verdict();
  }
  function step(input){
    if(firstHit||count>=cfg.maxSteps)throw Error('This attempt has ended. Submit or reset.');
    if(input.length!==14||!Array.from(input).every(Number.isFinite))throw Error('Expected 14 ALOHA joint and gripper commands.');
    last=Array.from(input,(x,i)=>Math.fround(limit(x,cfg.lo[i],cfg.hi[i])));
    const u=last.slice(),[closed,open]=cfg.gripCtrl;
    for(const i of [6,13]){
      const f=Math.fround,ratio=f(f(u[i]-f(cfg.lo[i]))/f(cfg.followerRange));
      u[i]=f(f(ratio*f(open-closed))+f(closed));
    }
    d.ctrl.set(u);
    for(let i=0;i<cfg.steps;i++)mj.mj_step(m,d);
    mj.mj_step1(m,d);
    if(!d.qpos.every(Number.isFinite))throw Error('Unstable ALOHA simulation.');
    count++;
    latest=verdict();
    if(latest.success)firstHit=latest;
    return latest;
  }
  // Target the centre of the pads. A 6-D pose is optional. With translation
  // alone the two wrists can reorient to reach the target. The jacobian uses
  // the pad centre rather than the offset calibration site.
  const ik=new mj.MjData(m),jp=new mj.DoubleBuffer(3*m.nv),jr=new mj.DoubleBuffer(3*m.nv);
  const center=(i=0,data=d)=>read(data.site_xpos,cfg.tips[i]+1).map((v,j)=>
    .5*(v+data.site_xpos[3*(cfg.tips[i]+2)+j]));
  const basis=(i=0,data=d)=>Array.from(data.site_xmat.subarray(9*cfg.tips[i],9*(cfg.tips[i]+1)));
  function solve(i,goal,R,u=last) {
    const slot=8*i,off=7*i,arm=u.slice(off,off+6);
    const point=new Float64Array(3),w=.12,n=m.nv,id=cfg.tips[i];
    ik.qpos.set(d.qpos);
    let cost=Infinity,best=arm.slice();
    for(let t=0;t<42;t++){
      ik.qpos.set(arm,slot);
      mj.mj_fwdPosition(m,ik);
      const p=center(i,ik),a=basis(i,ik);
      const err=goal.map((v,j)=>v-p[j]);
      if(R)for(let j=0;j<3;j++){
        let v=0;
        for(let k=0;k<3;k++){
          const h=3*((j+1)%3)+k,l=3*((j+2)%3)+k;
          v+=a[h]*R[l]-a[l]*R[h];
        }
        err.push(v*w*.5);
      }
      const c=Math.hypot(...err);
      if(c<cost){cost=c;best=arm.slice()}
      if(c<.00002)break;
      point.set(p);
      mj.mj_jac(m,ik,jp,jr,point,m.site_bodyid[id]);
      const J=jp.GetView(),W=jr.GetView();
      const M=err.map((_,row)=>arm.map((_,j)=>row<3?J[n*row+slot+j]:w*W[n*(row-3)+slot+j]));
      const D=arm.map((_,j)=>arm.map((_,k)=>M.reduce((s,r)=>s+r[j]*r[k],j===k?.000045:0))
          .concat(M.reduce((s,r,h)=>s+r[j]*err[h],0)));
      for(let j=0;j<6;j++){
        const diag=D[j][j];
        for(let k=j;k<=6;k++)D[j][k]/=diag;
        for(let r=0;r<6;r++)if(r!==j){
          const val=D[r][j];
          for(let k=j;k<=6;k++)D[r][k]-=D[j][k]*val;
        }
      }
      const scale=.16/Math.max(.16,...D.map(r=>Math.abs(r[6])));
      for(let j=0;j<6;j++)arm[j]=limit(arm[j]+scale*D[j][6],cfg.lo[off+j],cfg.hi[off+j]);
    }
    return best;
  }
  const gripTarget=i=>limit((last[7*i+6]-cfg.lo[7*i+6])/cfg.followerRange,0,1);
  function orientation(axes,deg){
    const a=axes.slice();
    for(let k=0;k<3;k++){
      const f=deg[k]*Math.PI/180,s=Math.sin(f),c=Math.cos(f);
      for(let l=0;l<3;l++){
        const p=3*((k+1)%3)+l,q=3*((k+2)%3)+l;
        [a[p],a[q]]=[c*a[p]-s*a[q],s*a[p]+c*a[q]];
      }
    }
    return a;
  }
  // Solve both targets before advancing a tick. Preserve the opposite
  // arm's previous follower command, including a partially closed gripper.
  function plan(targets){
    const a=last.slice(),b=a.slice(),seen=new Set();
    let n=1;
    for(const {i,xyz,deg,opening:width} of targets){
      if(![0,1].includes(i)||seen.has(i))throw Error('Choose each arm only once.');
      seen.add(i);
      const j=7*i;
      if(width!==undefined){
        b[j+6]=cfg.lo[j+6]+limit(width,0,1)*cfg.followerRange;
        n=Math.max(n,Math.ceil(14*Math.abs(width-gripTarget(i))));
      }
      const rotate=deg&&deg.some(v=>Math.abs(v)>1e-6);
      if(!xyz&&!rotate)continue;
      const start=center(i),r=xyz||start;
      // Correct small repeatable servo droop without accumulating an error
      // into the next command if the gripper hit an obstacle.
      ik.qpos.set(d.qpos);
      ik.qpos.set(a.slice(j,j+6),i*8);
      mj.mj_fwdPosition(m,ik);
      const reach=center(i,ik);
      const goal=r.map((v,k)=>v+limit(reach[k]-start[k],-.023,.023));
      const R=rotate?orientation(basis(i,ik),deg):null;
      const q=solve(i,goal,R,a);
      n=Math.max(n,Math.ceil(Math.hypot(...r.map((x,k)=>x-start[k]))/.006));
      for(let k=0;k<6;k++){
        b[j+k]=q[k];
        n=Math.max(n,Math.ceil(Math.abs(b[j+k]-a[j+k])/.048));
      }
    }
    n=Math.min(n,125);
    return {n,at:t=>a.map((v,k)=>Math.fround(v+(b[k]-v)*limit(t/n,0,1)))};
  }
  reset();
  return {m,d,cfg,index,tcp,solve,center,basis,plan,gripTarget,object,fingerIds,opening,step,reset,
    objects:rule.kind==='joint'?undefined:objects,assess:verdict,
    get last(){return last.slice()},get firstHit(){return firstHit},
    get horizon(){return count>=cfg.maxSteps&&!firstHit},
    evaluate:()=>firstHit||latest,dispose(){ik.delete();jp.delete();jr.delete();d.delete();m.delete()}};
}
export {alohaDriver};
