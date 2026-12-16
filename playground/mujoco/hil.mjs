// Control and task logic adapted from gym-hil for the browser.
// Copyright 2024 The HuggingFace Inc. team. All rights reserved.
// gym-hil 0.1.14 (Apache-2.0). The native wrapper accepts three
// normalized position increments and a Robotiq command in [0, 2].
function hilDriver({mj,m,d,cfg,index,tcp,fingerIds,basis,objects,limit,distance,
  inertia,J,K,dot,matVec,inverse,rotationError,checkWarnings,dispose}){
  const pick=cfg.id==='hil-pick',desired=[1,0,0,0,-1,0,0,0,-1];
  const opening=()=>limit(1-d.qpos[cfg.driver]/.8,0,1);
  const sensor=i=>Array.from(d.sensordata.subarray(i,i+3));
  const object=()=>sensor(cfg.sensors[0]);
  let steps,firstHit,out,penalty,reward;
  function reset(){
    mj.mj_resetData(m,d);
    for(const [k,v] of Object.entries(cfg.state))if(v.length)d[k].set(v);
    d.time=cfg.time;steps=0;firstHit=null;out=false;penalty=0;reward=null;
    mj.mj_forward(m,d);
  }
  function control(){
    // The reference computes its Jacobian and bias from the previous
    // integration state, with no extra mj_forward between substeps.
    const Y=inertia(),q=d.qpos,v=d.qvel,rot=basis();
    const angle=Math.acos(limit((rot[0]-rot[4]-rot[8]-1)/2,-1,1));
    const scale=angle<1e-8?1:angle/Math.sin(angle);
    const err=tcp().map((p,i)=>d.mocap_pos[i]-p).concat(rotationError(desired,rot).map(x=>x*scale));
    const task=err.map((e,i)=>200*e-2*Math.sqrt(200)*dot(J[i],v));
    const rest=cfg.arm0.map((p,i)=>.5*(p-q[i])-Math.SQRT2*v[i]);
    // Jᵀ Λ (task - J M⁻¹ rest) + rest. gym-hil uses a truncated
    // pseudoinverse when the full 6x6 determinant falls below 1e-2.
    const wrench=matVec(inverse(K,6,0,.01),task.map((x,i)=>x-dot(Y[i],rest)));
    for(let i=0;i<7;i++){
      let tau=d.qfrc_bias[i]+rest[i];
      for(let j=0;j<6;j++)tau+=J[j][i]*wrench[j];
      d.ctrl[i]=tau;
    }
  }
  function evaluate(){
    const p=object(),outside=p.slice(0,2).some((v,i)=>v<cfg.area[0][i]||v>cfg.area[1][i]);
    // Upstream step() in sparse mode tests reward == 1. PickCube's
    // separate dense-mode _is_success() adds a gripper proximity test.
    const terms=pick?[{op:'lift',argument:'cube',destination:'above 10 cm',met:p[2]-cfg.z0>.1}]:
      cfg.sensors.map((id,i)=>({op:'place',argument:'block '+(i+1),destination:'target '+(i+1),
        met:distance(sensor(id),sensor(cfg.targets[i]))<.03}));
    return {terms,success:terms.every(t=>t.met),outside,step:steps};
  }
  function step(raw){
    if(firstHit||out)throw Error('Episode ended. Reset for another attempt.');
    if(raw.length!==4||raw.some((x,i)=>!Number.isFinite(x)||x<(i===3?0:-1)||x>(i===3?2:1)))
      throw Error('Invalid gym-hil command.');
    for(let i=0;i<3;i++)d.mocap_pos[i]=limit(d.mocap_pos[i]+Math.fround(raw[i])*cfg.scale[i],cfg.low[i],cfg.high[i]);
    const g=d.ctrl[7]/255,dx=Math.fround(raw[3])-1;
    penalty=(dx<-.5&&g>.9)||(dx>.5&&g<.1)?cfg.penalty:0;
    d.ctrl[7]=255*limit(g+dx,0,1);
    for(let i=0;i<cfg.steps;i++){control();mj.mj_step(m,d)}
    checkWarnings();
    steps++;
    const result=evaluate();
    reward=Number(result.success);
    if(result.success)firstHit=result;
    out=result.outside;
    return result;
  }
  reset();
  return {cfg,m,d,index,reset,step,tcp,basis,object,objects,opening,evaluate,fingerIds,dispose,
    get firstHit(){return firstHit},get out(){return out},get gripCommand(){return 1-d.ctrl[7]/255},
    get penalty(){return penalty},get lastReward(){return reward},get horizon(){return steps>=cfg.maxSteps}};
}
export {hilDriver};
