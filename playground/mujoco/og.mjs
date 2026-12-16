// OGBench 1.2.2 single-task UR5e environments. Only joint actuator
// commands affect the live arm. The separate IK data is kinematic only.
export function ogDriver({mj,m,d,cfg,index,site,geom,joint,limit,distance}){
  const fingers=cfg.fingers.map(n=>index(1,n)),shadow=new mj.MjData(m);
  const buffers=[3*m.nv,3*m.nv,4,4,4,4,3].map(n=>new mj.DoubleBuffer(n));
  const [jp,jr,rotation,inv,target,errQuat,velocity]=buffers;
  const attach=index(6,cfg.attach),pinch=index(6,cfg.pinch);
  const tcp=()=>site(cfg.pinch);
  const yaw=()=>Math.atan2(d.site_xmat[9*pinch+3],d.site_xmat[9*pinch]);
  const opening=()=>1-limit(d.qpos[6]/.8,0,1);
  const scene=cfg.kind==='scene';
  const slides=scene?['drawer_slide','window_slide']:[];
  const buttons=[...cfg.initialButtons];
  const buttonQ=buttons.map((_,i)=>m.jnt_qposadr[index(3,'buttonbox_joint_'+i)]);
  const cube=c=>Array.from(d.qpos.subarray(c.qpos,c.qpos+3));
  const object=()=>cfg.cubes.length?cube(cfg.cubes[0]):geom('btngeom_0');
  function objects(){
    const values={};
    cfg.cubes.forEach((c,i)=>{values['object_'+i]=cube(c);values['goal:object_'+i]=c.goal});
    buttons.forEach((_,i)=>{values['button_'+(i+1)]=scene?site('btntop_'+i):geom('btngeom_'+i)});
    for(const name of ['drawer','window'])if(scene)values[name]=site(name+'_handle_center');
    return values;
  }
  function action(p,angle,width){
    const current=tcp(),r=angle==null?0:angle-yaw();
    return [...p.map((v,i)=>limit((v-current[i])/cfg.scale[i],-1,1)),
      limit(Math.atan2(Math.sin(r),Math.cos(r))/cfg.scale[3],-1,1),
      limit((opening()-width)/cfg.scale[4],-1,1)];
  }
  let count,firstHit,pending;
  const jac=Array.from({length:6},()=>new Float64Array(6));
  const mat=Array.from({length:6},()=>new Float64Array(7));
  const update=new Float64Array(6);
  // Damped least squares for the six rows of the attachment-site Jacobian.
  function solveStep(){
    for(let i=0;i<6;i++){
      for(let j=0;j<6;j++){
        let v=i===j?1e-12:0;
        for(let k=0;k<6;k++)v+=jac[i][k]*jac[j][k];
        mat[i][j]=v;
      }
    }
    for(let k=0;k<6;k++){
      let pivot=k;
      for(let j=k+1;j<6;j++)if(Math.abs(mat[j][k])>Math.abs(mat[pivot][k]))pivot=j;
      if(k!==pivot)[mat[pivot],mat[k]]=[mat[k],mat[pivot]];
      const norm=mat[k][k];
      for(let i=k;i<=6;i++)mat[k][i]/=norm;
      for(let j=0;j<6;j++){
        if(j===k)continue;
        const coeff=mat[j][k];
        for(let i=k;i<=6;i++)mat[j][i]-=coeff*mat[k][i];
      }
    }
    let largest=0;
    for(let i=0;i<6;i++){
      let x=0;
      for(let j=0;j<6;j++)x+=jac[j][i]*mat[j][6];
      update[i]=x;largest=Math.max(largest,Math.abs(x));
    }
    const scale=largest>Math.PI/4?Math.PI/4/largest:1;
    for(let i=0;i<6;i++)shadow.qpos[i]+=update[i]*scale;
  }
  function ik(xyz,angle){
    shadow.qpos.set(d.qpos);
    // Rz(yaw) Rx(pi) Rz(pi/2). The gripper attachment is 155.8 mm
    // above the pinch point at the enforced downward tool orientation.
    const half=angle/2-Math.PI/4;
    target.GetView().set([0,Math.cos(half),Math.sin(half),0]);
    xyz[2]+=.1558;
    for(let k=0;k<20;k++){
      mj.mj_kinematics(m,shadow);mj.mj_comPos(m,shadow);
      mj.mju_mat2Quat(rotation.GetView(),shadow.site_xmat.subarray(attach*9,attach*9+9));
      mj.mju_negQuat(inv.GetView(),rotation.GetView());
      mj.mju_mulQuat(errQuat.GetView(),target.GetView(),inv.GetView());
      mj.mju_quat2Vel(velocity.GetView(),errQuat.GetView(),1);
      let pos=0,rot=0;
      for(let i=0;i<3;i++){
        const dp=xyz[i]-shadow.site_xpos[attach*3+i],dr=velocity.GetView()[i];
        mat[i][6]=dp;mat[i+3][6]=dr;
        pos+=dp*dp;rot+=dr*dr;
      }
      if(pos<=1e-8&&rot<=1e-8)break;
      mj.mj_jacSite(m,shadow,jp,jr,attach);
      for(let i=0;i<3;i++){
        const k=i*m.nv;
        jac[i].set(jp.GetView().subarray(k,k+6));jac[i+3].set(jr.GetView().subarray(k,k+6));
      }
      solveStep();
    }
    d.ctrl.set(shadow.qpos.subarray(0,6));
  }
  function lamps(){
    for(let i=0;i<buttons.length;i++){
      const color=cfg.colors[buttons[i]];
      m.geom_rgba.set(color,4*cfg.buttonGeoms[i]);
      if(scene){
        m.dof_damping[m.jnt_dofadr[index(3,slides[i])]]=buttons[i]?2:1e6;
        m.mat_rgba.set(color,4*cfg.handles[i]);
      }
    }
  }
  function updateColors(){
    for(const c of cfg.cubes){
      const rgba=distance(cube(c),c.goal)<=.04?c.light:c.color;
      for(const id of c.geoms)m.geom_rgba.set(rgba,4*id);
    }
  }
  function reset(){
    count=0;firstHit=null;pending=null;
    const options=m.opt;
    if(options.timestep!==cfg.timestep)throw Error('Unexpected OGBench physics timestep.');
    options.delete();
    mj.mj_resetData(m,d);mj.mj_resetData(m,shadow);
    for(const [key,v] of Object.entries(cfg.state))d[key].set(v);
    d.time=cfg.time;
    buttons.splice(0,buttons.length,...cfg.initialButtons);
    lamps();updateColors();
    mj.mj_forward(m,d);
  }
  function evaluate(){
    const wrong=buttons.reduce((v,x,i)=>v+Number(x!==cfg.targetButtons[i]),0);
    let gap=0;
    for(const c of cfg.cubes)gap=Math.max(gap,distance(cube(c),c.goal));
    slides.forEach((s,i)=>{gap=Math.max(gap,Math.abs(joint(s)-cfg.slides[i]))});
    return {success:wrong===0&&gap<=.04,error:gap,tolerance:.04,strict:false,extra:!wrong,unit:'m',wrong};
  }
  function step(raw){
    if(firstHit)throw Error('The OGBench episode has ended.');
    if(raw.length!==5||!raw.every(Number.isFinite))throw Error('Invalid OGBench action.');
    const a=raw.map((v,i)=>limit(v,-1,1)*cfg.scale[i]);
    const xyz=tcp().map((x,i)=>limit(x+a[i],cfg.workspace[0][i],cfg.workspace[1][i]));
    ik(xyz,yaw()+a[3]);
    d.ctrl[6]=255*limit(1-opening()+a[4],0,1);
    const before=buttonQ.map(j=>d.qpos[j]);
    for(let j=0;j<cfg.steps;j++)mj.mj_step(m,d);
    mj.mj_rnePostConstraint(m,d);
    if(!d.qpos.every(Number.isFinite))throw Error('Physics became unstable. Reset this attempt.');
    for(let i=0;i<buttonQ.length;i++){
      if(before[i]>-.02&&d.qpos[buttonQ[i]]<=-.02){
        if(scene)buttons[i]^=1;
        else for(let j=0;j<buttons.length;j++){
          if(Math.abs(Math.floor(i/cfg.cols)-Math.floor(j/cfg.cols))+Math.abs(i%cfg.cols-j%cfg.cols)<=1)buttons[j]^=1;
        }
      }
    }
    if(buttons.length){lamps();mj.mj_forward(m,d)}
    updateColors();
    // The single-task registrations evaluate the state from *before*
    // this step. The upstream time limit is omitted for browser practice.
    count++;
    if(pending?.success)firstHit={...pending,step:count};
    pending=evaluate();
  }
  reset();
  return {cfg,m,d,index,reset,step,tcp,opening,object,objects,evaluate,action,yaw,buttons,fingerIds:fingers,
    get firstHit(){return firstHit},
    dispose(){for(const b of buffers)b.delete();shadow.delete();d.delete();m.delete()}};
}
