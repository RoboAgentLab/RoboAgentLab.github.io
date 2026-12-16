// Operational-space pose controller for the Panda in LIBERO (1.4) and robosuite (1.5).
// Index arrays are checked by the exporter. No IK teleport, mocap target,
// state injection or success shortcut is used during a policy step.
function oscDriver({mj,m,d,cfg,index,site,limit,distance}){
  const suite=cfg.family==='suite';
  const ee=index(6,cfg.tcp),fingerIds=cfg.fingers.map(s=>index(1,s));
  const jp=new mj.DoubleBuffer(3*m.nv),jr=new mj.DoubleBuffer(3*m.nv);
  const tcp=()=>site(cfg.tcp);
  const opening=()=>limit((d.qpos[7]-d.qpos[8])/.08,0,1);
  const pos=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]];
  const objects=()=>suite&&cfg.rule.kind==='door'?{handle:pos(d.site_xpos,cfg.rule.handle)}:Object.fromEntries(Object.entries(cfg.bodies).map(([k,id])=>[k,pos(d.xpos,id)]));
  const object=()=>suite?Object.values(objects())[0]:pos(d.xpos,cfg.rules[0].body??cfg.bodies[cfg.rules[0].parent]);
  const basis=()=>Array.from(d.site_xmat.subarray(ee*9,ee*9+9));
  const matrix=(n,k=n)=>Array.from({length:n},()=>new Float64Array(k));
  const matVec=(M,v)=>M.map(row=>dot(row,v));
  function dot(a,b){let x=0; for(let k=0;k<a.length;k++)x+=a[k]*b[k];return x}
  function rotate(r,p){return [0,3,6].map(i=>r[i]*p[0]+r[i+1]*p[1]+r[i+2]*p[2])}
  function rotationError(goal,current){
    return [0,1,2].map(i=>{
      const a=3*((i+1)%3),b=3*((i+2)%3);
      let x=0;
      for(let j=0;j<3;j++)x+=current[a+j]*goal[b+j]-current[b+j]*goal[a+j];
      return x*.5;
    });
  }
  function rotateBy(rot,current){
    const angle=Math.hypot(...rot);
    if(angle<1e-10)return current.slice();
    const [x,y,z]=rot.map(v=>v/angle),c=Math.cos(angle),s=Math.sin(angle),k=1-c;
    const R=[c+x*x*k,x*y*k-z*s,x*z*k+y*s, y*x*k+z*s,c+y*y*k,y*z*k-x*s,
      z*x*k-y*s,z*y*k+x*s,c+z*z*k];
    return current.map((_,i)=>{
      const a=i-i%3,b=i%3;
      return R[a]*current[b]+R[a+1]*current[b+3]+R[a+2]*current[b+6];
    });
  }
  // Invert the small symmetric matrices with pivoting. At rank loss use
  // a spectral pseudoinverse, ignoring only singular values below rcond.
  function pseudo(A,n,start){
    const B=matrix(n),U=matrix(n);
    for(let i=0;i<n;i++){
      U[i][i]=1;
      for(let j=0;j<n;j++)B[i][j]=A[start+i][start+j];
    }
    for(let sweep=0;sweep<40;sweep++){
      let changed=false;
      for(let p=0;p<n;p++)for(let q=p+1;q<n;q++){
        const off=B[p][q];
        if(Math.abs(off)<1e-16)continue;
        const a=.5*Math.atan2(2*off,B[q][q]-B[p][p]),c=Math.cos(a),s=Math.sin(a);
        for(const X of [B,U])for(let r=0;r<n;r++){
          const x=X[r][p],y=X[r][q];
          X[r][p]=c*x-s*y;X[r][q]=s*x+c*y;
        }
        for(let j=0;j<n;j++){
          const x=B[p][j],y=B[q][j];
          B[p][j]=c*x-s*y;B[q][j]=s*x+c*y;
        }
        B[p][q]=B[q][p]=0;changed=true;
      }
      if(!changed)break;
    }
    const cutoff=Math.max(...B.map((row,i)=>Math.abs(row[i])))*1e-15;
    return U.map(u=>U.map(v=>u.reduce((s,x,i)=>s+(Math.abs(B[i][i])>cutoff?x*v[i]/B[i][i]:0),0)));
  }
  function inverse(A,n=A.length,start=0){
    const B=matrix(n,2*n);
    let magnitude=0;
    for(let i=0;i<n;i++){
      for(let j=0;j<n;j++)B[i][j]=A[start+i][start+j];
      B[i][n+i]=1;magnitude=Math.max(magnitude,Math.abs(B[i][i]));
    }
    for(let i=0;i<n;i++){
      let k=i;
      for(let j=i+1;j<n;j++)if(Math.abs(B[j][i])>Math.abs(B[k][i]))k=j;
      if(Math.abs(B[k][i])<=magnitude*1e-12)return pseudo(A,n,start);
      if(k!==i)[B[k],B[i]]=[B[i],B[k]];
      const den=B[i][i];
      for(let j=i;j<2*n;j++)B[i][j]/=den;
      for(let r=0;r<n;r++)if(r!==i){
        const z=B[r][i];for(let j=i;j<2*n;j++)B[r][j]-=z*B[i][j];
      }
    }
    return B.map(row=>row.subarray(n));
  }
  const J=matrix(6,7),M=matrix(7),K=matrix(6);
  let goalRot,grip,firstHit;
  function control(goal,sign){
    mj.mj_jacSite(m,d,jp,jr,ee);
    for(let i=0;i<3;i++){
      const j=i*m.nv;
      J[i].set(jp.GetView().subarray(j,j+7));
      J[i+3].set(jr.GetView().subarray(j,j+7));
    }
    const qM=d.qM,adr=m.dof_Madr,parent=m.dof_parentid,q=d.qpos,v=d.qvel;
    for(let i=0;i<7;i++){
      let k=adr[i];
      for(let j=i;j>=0;j=parent[j])M[i][j]=M[j][i]=qM[k++];
    }
    const Minv=inverse(M),Y=J.map(r=>matVec(Minv,r));
    for(let i=0;i<6;i++)for(let j=0;j<=i;j++)K[i][j]=K[j][i]=dot(J[i],Y[j]);
    const err=tcp().map((x,i)=>goal[i]-x).concat(rotationError(goalRot,basis()));
    const F=err.map((e,i)=>cfg.kp[i]*e-cfg.kd[i]*dot(J[i],v));
    const wrench=matVec(inverse(K,3),F.slice(0,3)).concat(matVec(inverse(K,3,3),F.slice(3)));
    const rest=cfg.arm0.map((p,i)=>10*(p-q[i])-2*Math.sqrt(10)*v[i]);
    const nullPart=matVec(inverse(K),matVec(J,rest)),bias=d.qfrc_bias,ctrl=d.ctrl,bounds=m.actuator_ctrlrange;
    for(let i=0;i<7;i++){
      let torque=bias[i]+dot(M[i],rest);
      for(let j=0;j<6;j++)torque+=J[j][i]*(wrench[j]-nullPart[j]);
      ctrl[i]=limit(torque,bounds[2*i],bounds[2*i+1]);
    }
    grip=limit(grip-cfg.speed*sign,-1,1);
    ctrl[7]=.02*(1+grip);ctrl[8]=-ctrl[7];
  }
  function contact(a,b){
    const contacts=d.contact;
    try{
      for(let i=0;i<d.ncon;i++){
        const c=contacts.get(i);
        try{
          if(a.includes(c.geom1)&&b.includes(c.geom2)||a.includes(c.geom2)&&b.includes(c.geom1))return true;
        }finally{c.delete()}
      }
      return false;
    }finally{contacts.delete()}
  }
  function rule(r){
    if(r.joints){
      const test=i=>r.comparison==='gt'?d.qpos[i]>r.threshold:r.comparison==='ge'?d.qpos[i]>=r.threshold:d.qpos[i]<r.threshold;
      return r.op==='open'||r.op==='turnon'?r.joints.some(test):r.joints.every(test);
    }
    const p=pos(d.xpos,r.body);
    if(r.site===undefined){
      const b=pos(d.xpos,r.targetBody);
      return b[2]<=p[2]&&Math.hypot(p[0]-b[0],p[1]-b[1])<.03&&contact(r.a,r.b);
    }
    const R=d.site_xmat.subarray(9*r.site,9*r.site+9),s=pos(d.site_xpos,r.site);
    if(r.op==='in'){
      const size=rotate(R,r.size).map(Math.abs);
      return p.every((x,i)=>x>s[i]-size[i]-(i===2?.01:0)&&x<s[i]+size[i]);
    }
    const [x,y,z]=rotate(R,p.map((v,i)=>v-s[i]));
    return Math.abs(x)<r.size[0]&&Math.abs(y)<r.size[1]&&z>r.size[2]-.005&&z<r.size[2]+.1&&
      (!r.a||contact(r.a,r.b));
  }
  function suiteTerms(r){
    const term=(op,argument,met,destination=argument)=>({op,argument,destination,met});
    if(r.kind==='lift')return [term('lift','cube',d.xpos[3*r.body+2]>r.z)];
    if(r.kind==='door')return [term('open','door',d.qpos[r.addr]>.3)];
    if(r.kind==='stack')return [
      term('lift','red cube',d.xpos[3*r.body+2]>r.z),
      term('stack','red cube',contact(r.a,r.b),'green cube'),
      term('release','red cube',!(contact(r.a,r.left)&&contact(r.a,r.right)))];
    if(r.kind!=='peg'&&r.kind!=='bin')throw Error('Unsupported goal.');
    return r.parts.flatMap(o=>{
      const p=pos(d.xpos,o.body);
      let placed;
      if(r.kind==='peg'){
        const q=pos(d.xpos,o.peg);
        placed=Math.abs(p[0]-q[0])<.03&&Math.abs(p[1]-q[1])<.03&&p[2]<o.z;
      }else placed=p.every((v,i)=>v>o.low[i]&&v<o.high[i]);
      return [term('place',o.name,placed,'matching '+r.kind),
        term('move away from',o.name,1-Math.tanh(10*distance(p,tcp()))<.6)];
    });
  }
  function evaluate(){
    const terms=suite?suiteTerms(cfg.rule):cfg.rules.map(r=>({op:r.op,argument:r.argument,destination:r.destination,met:rule(r)}));
    return {terms,success:terms.every(x=>x.met)};
  }
  function reset(){
    mj.mj_resetData(m,d);
    for(const [k,v] of Object.entries(cfg.state))if(v.length)d[k].set(v);
    d.time=cfg.time;goalRot=cfg.rotation0.slice();grip=0;firstHit=null;
    mj.mj_forward(m,d);
  }
  // MuJoCo 3.9 returns a vector owned by MjData. 3.3 returns a copy.
  const warningView=mj.mj_versionString()==='3.9.0'?d.warning:null;
  function checkWarnings(){
    const list=warningView??d.warning;
    try{
      for(let i=0;i<list.size();i++){
        const entry=list.get(i);
        try{if(entry.number)throw Error('MuJoCo warning '+i+' during simulation. Reset this attempt.')}
        finally{entry.delete()}
      }
    }finally{if(!warningView)list.delete()}
  }
  function step(raw){
    if(firstHit)throw Error('The task is complete. Reset for another attempt.');
    if(raw.length!==7||!raw.every(Number.isFinite))throw Error('Expected a 7D pose and gripper command.');
    const a=cfg.scale.map((v,i)=>v*limit(raw[i],-1,1));
    let goal;
    for(let s=0;s<cfg.steps;s++){
      // Native robosuite 1.5 uses split stepping, one gripper command
      // per policy step, and updates the reference from achieved orientation.
      if(suite)mj.mj_step1(m,d);
      else {mj.mj_forward(m,d);mj.mj_forward(m,d)}
      if(!s){
        goal=tcp().map((x,i)=>x+a[i]);
        if(suite||a.slice(3).some(x=>Math.abs(x)>1e-8))goalRot=rotateBy(a.slice(3),basis());
      }
      control(goal,suite&&s?0:Math.sign(raw[6]));
      if(suite)mj.mj_step2(m,d);else mj.mj_step(m,d);
    }
    // Native bddl_base_domain evaluates before the next mj_forward.
    checkWarnings();
    const result=evaluate();if(!suite&&result.success)firstHit=result;
    return result;
  }
  reset();
  return {cfg,m,d,index,reset,step,tcp,basis,rotateBy,rotationError,object,objects,opening,evaluate,
    fingerIds,get firstHit(){return firstHit},get gripCommand(){return (1+grip)*.5},
    dispose(){jp.delete();jr.delete();d.delete();m.delete()}};
}

export {oscDriver};
