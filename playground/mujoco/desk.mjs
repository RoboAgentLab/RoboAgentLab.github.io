// RoboDesk 1.0.0. Reimplementation of the end-effector controller and
// reward="success", action_repeat=1, with the dm_control 1.0.34 IK defaults.
// Only a scratch MjData is used for IK. The live robot receives controls.
export function deskDriver({mj,m,d,cfg,index,body,site,geom,joint,limit,distance}){
  const ik=new mj.MjData(m),jac=new mj.DoubleBuffer(3*m.nv);
  const tcpId=index(6,'end_effector'),fingerIds=cfg.fingers.map(n=>index(1,n));
  const tcp=()=>site('end_effector');
  const opening=()=>limit((d.qpos[7]+d.qpos[8])/.08,0,1);
  const object=()=>cfg.focus==='slide'?site('slide_handle'):
    cfg.focus==='drawer'?geom('drawer_handle'):body(cfg.focus);
  let count,firstHit;
  function reset(){
    count=0;firstHit=null;
    mj.mj_resetData(m,d);mj.mj_resetData(m,ik);
    for(const [key,v] of Object.entries(cfg.state))d[key].set(v);
    d.time=cfg.time;mj.mj_forward(m,d);
  }

  // J has three rows and six active hinge columns. Use the smaller
  // system J^T (J J^T + lambda I)^-1 to obtain a minimum-norm update.
  function solve(goal){
    ik.qpos.set(d.qpos);
    for(let it=0;it<100;it++){
      mj.mj_fwdPosition(m,ik);
      const err=goal.map((v,i)=>v-ik.site_xpos[3*tcpId+i]),norm=Math.hypot(...err);
      if(norm<1e-14)break;
      mj.mj_jacSite(m,ik,jac,null,tcpId);
      const J=jac.GetView(),n=m.nv,reg=norm>.1?.03:0;
      let a=reg,b=0,c=0,e=reg,f=0,g=reg;
      for(let i=0;i<6;i++){
        const x=J[i],y=J[n+i],z=J[2*n+i];
        a+=x*x;b+=x*y;c+=x*z;e+=y*y;f+=y*z;g+=z*z;
      }
      let A=e*g-f*f,B=c*f-b*g,C=b*f-c*e,det=a*A+b*B+c*C;
      if(det<1e-16){
        // Dampen at a singularity, where there is no unique inverse.
        a+=1e-8;e+=1e-8;g+=1e-8;
        A=e*g-f*f;B=c*f-b*g;C=b*f-c*e;det=a*A+b*B+c*C;
      }
      const E=a*g-c*c,F=b*c-a*f,G=a*e-b*b;
      const u=(A*err[0]+B*err[1]+C*err[2])/det,
            v=(B*err[0]+E*err[1]+F*err[2])/det,
            w=(C*err[0]+F*err[1]+G*err[2])/det;
      const delta=Array.from({length:6},(_,i)=>J[i]*u+J[n+i]*v+J[2*n+i]*w);
      const size=Math.hypot(...delta);
      if(!Number.isFinite(size)||norm/size>20)break;
      const scale=Math.min(1,2/size);
      for(let i=0;i<6;i++)ik.qpos[i]+=delta[i]*scale;
    }
    d.ctrl.set(ik.qpos.subarray(0,6));
  }
  const unscale=(x,[low,high])=>low+(x+1)*(high-low)*.5;
  function step(raw){
    if(raw.length!==5||!raw.every(Number.isFinite))throw Error('Invalid RoboDesk action.');
    const a=raw.map(x=>limit(x,-1,1));
    solve(tcp().map((v,i)=>v+cfg.scale*a[i]));
    const wrist=cfg.limits[6];
    d.ctrl[6]=limit(d.qpos[6]+cfg.wristScale*unscale(a[3],wrist),...wrist);
    d.ctrl[7]=d.ctrl[8]=unscale(a[4],cfg.limits[7]);
    for(let k=0;k<cfg.steps;k++){
      d.qfrc_applied.set(d.qfrc_bias.subarray(0,9));
      mj.mj_step2(m,d);mj.mj_step1(m,d);
    }
    if(!d.qpos.every(Number.isFinite))throw Error('Physics became unstable. Reset this attempt.');
    count++;
    if(!firstHit){
      const check=evaluate();
      if(check.success)firstHit={...check,step:count};
    }
  }
  function evaluate(){
    // A negative margin is inside the open success region.
    const check=(error,extra=true)=>({success:error<0&&extra,error,tolerance:0,strict:true,extra,unit:'m'});
    const {native:name,focus}=cfg;
    if(name==='open_slide')return check(.55-joint('slide_joint'));
    if(name==='open_drawer')return check(joint('drawer_joint')+.2);
    if(name.startsWith('push_'))return check(joint(name.slice(5)+'_light')+.00453);
    const [x,y,z]=body(focus);
    if(name==='stack'){
      const [a,b,c]=body('flat_block');
      return check(Math.hypot(x-a,y-b,z-c-.0377804)-.04);
    }
    if(name.endsWith('_off_table')){
      // Upstream stores views into xpos in 1.0.0. Check the captured
      // behavior in case a version stores copies instead.
      const stationary=cfg.tracksOriginal||cfg.objectNames.every(k=>
        k===focus||distance(body(k),cfg.original[k])<.01);
      return check(d.qpos[m.jnt_qposadr[index(3,focus)]+2]-.6,stationary);
    }
    if(name.endsWith('_in_bin'))return check(Math.max(.28-x,x-.52,.38-y,y-.62,-z,z-.4));
    if(name.endsWith('_in_shelf'))return check(Math.max(.2-x,1-y));
    if(name.startsWith('lift_'))return check(({flat_block:.78,upright_block:.86,ball:.81})[focus]-z);
    throw Error('Unknown RoboDesk goal.');
  }
  reset();
  return {cfg,m,d,reset,step,index,tcp,object,opening,fingerIds,evaluate,get firstHit(){return firstHit},
    dispose(){jac.delete();ik.delete();d.delete();m.delete()}};
}
