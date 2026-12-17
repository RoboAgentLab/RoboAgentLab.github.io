// gym-lowcostrobot a1a2286, Julien Perez, Apache-2.0.
// Browser port of the EE controller and geometric is_success predicates.
function lowcostDriver({mj,m,d,cfg,index,site,body,limit,distance}){
  const tip=index(6,cfg.tcp), jac=new mj.DoubleBuffer(3*m.nv);
  const fingerIds=cfg.fingers.map(name=>index(1,name));
  const tcp=()=>site(cfg.tcp);
  const object=()=>body(cfg.kind==='stack'?'cube_blue':'cube');
  const objects=()=>cfg.kind==='stack'?{blue:object(),red:body('cube_red')}:
    cfg.target?{cube:object(),goal:cfg.target.slice()}:{cube:object()};
  const goal=()=>cfg.kind==='stack'?body('cube_red').map((v,i)=>v+(i===2?.03:0)):
    cfg.kind==='reach'?object():cfg.target;
  const low=m.actuator_ctrlrange[10],high=m.actuator_ctrlrange[11];
  const width=q=>limit((high-q)/(high-low),0,1);
  const opening=()=>cfg.hasGrip?width(d.qpos[5]):0;
  let steps,firstHit;

  function reset(){
    mj.mj_resetData(m,d);
    for(const [key,v] of Object.entries(cfg.state))if(v.length)d[key].set(v);
    d.time=cfg.time;
    mj.mj_forward(m,d);
    steps=0;firstHit=null;
  }

  function inverse(err){
    const q=Array.from(d.qpos.subarray(0,6));
    if(Math.hypot(...err)<.01)return q;
    // The native loop does not change data.qpos while iterating. Compute
    // its damped least-squares update once, then take all ten clipped steps.
    mj.mj_jacSite(m,d,jac,null,tip);
    const J=jac.GetView(),n=m.nv;
    let a=.15,b=0,c=0,e=.15,f=0,g=.15;
    for(let i=0;i<6;i++){
      const x=J[i],y=J[n+i],z=J[2*n+i];
      a+=x*x;b+=x*y;c+=x*z;e+=y*y;f+=y*z;g+=z*z;
    }
    const A=e*g-f*f,B=c*f-b*g,C=b*f-c*e,det=a*A+b*B+c*C;
    const E=a*g-c*c,F=b*c-a*f,G=a*e-b*b;
    const u=(A*err[0]+B*err[1]+C*err[2])/det,
          v=(B*err[0]+E*err[1]+F*err[2])/det,
          w=(C*err[0]+F*err[1]+G*err[2])/det;
    const delta=q.map((_,i)=>J[i]*u+J[n+i]*v+J[2*n+i]*w);
    const scale=.5/Math.max(1,Math.hypot(...delta));
    for(let j=0;j<10;j++){
      for(let i=0;i<6;i++)q[i]=limit(q[i]+scale*delta[i],m.jnt_range[2*i],m.jnt_range[2*i+1]);
    }
    return q;
  }

  function predicate(a,b){
    const error=distance(a,b);
    return {success:error<cfg.tolerance,error,tolerance:cfg.tolerance,strict:true,unit:'m',extra:true,step:steps};
  }
  const evaluate=()=>predicate(cfg.kind==='reach'?tcp():object(),goal());
  function step(raw){
    if(firstHit)throw Error('Submit or reset the completed task.');
    if(raw.length!==3+Number(cfg.hasGrip)||!raw.every(Number.isFinite))throw Error('Invalid Low Cost Robot action.');
    const a=raw.map(x=>Math.fround(limit(x,-1,1)));
    const p=tcp(),err=p.map((v,i)=>Math.fround(a[i]*Math.fround(.05)));
    err[2]=Math.max(-p[2],err[2]);
    const q=inverse(err);
    q[5]=cfg.hasGrip?limit(d.qpos[5]+Math.fround(a[3]*Math.fround(.2)),low,high):0;
    d.ctrl.set(q);
    for(let i=0;i<cfg.steps;i++)mj.mj_step(m,d);
    steps++;
    // Read the post-step body/site samples, exactly as the Gym environments do.
    const result=evaluate();
    if(result.success)firstHit=result;
    return result;
  }

  // Feedback uses the visible tool position only. Each sample goes through
  // the original bounded EE action, including the native 1 cm deadband.
  function action(xyz,width){
    const p=tcp(),err=xyz.map((x,i)=>x-p[i]),norm=Math.hypot(...err);
    const scale=norm<.0015?0:Math.max(1,.0102/norm);
    const a=err.map(x=>Math.fround(limit(x*scale/.05,-1,1)));
    if(cfg.hasGrip)a.push(Math.fround(limit((high-width*(high-low)-d.qpos[5])/.2,-1,1)));
    return a;
  }
  reset();
  return {m,d,cfg,index,fingerIds,tcp,object,objects,opening,reset,step,evaluate,action,predicate,
    get firstHit(){return firstHit},get horizon(){return steps>=cfg.maxSteps},
    get gripCommand(){return cfg.hasGrip?width(d.ctrl[5]):0},
    dispose(){jac.delete();d.delete();m.delete()}};
}
export {lowcostDriver};
