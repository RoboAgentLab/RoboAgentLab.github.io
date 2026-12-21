import {geoState} from './geomotion.mjs';
import {hilDriver} from './hil.mjs';
// Seven-joint arm Jacobian and operational-space inertia. LIBERO and robosuite use
// an incremental pose controller. gym-hil supplies a separate setpoint
// controller with coupled translation and orientation.
function oscDriver({mj,m,d,cfg,index,site,limit,distance}){
  const suite=cfg.family==='suite',zoo=cfg.family==='zoo',compo=cfg.family==='compo';
  // Cabinet and stove joints may precede the arm. The exporter checks
  // that the arm is a contiguous independent chain in qpos and qvel.
  const offset=cfg.armOffset??0;
  const ee=index(6,cfg.tcp),fingerIds=cfg.fingers.map(s=>index(1,s));
  const jp=new mj.DoubleBuffer(3*m.nv),jr=new mj.DoubleBuffer(3*m.nv);
  const tcp=()=>site(cfg.tcp);
  const opening=()=>{
    const spread=d.qpos[offset+7]-d.qpos[offset+8];
    if(!compo)return limit(spread/.08,0,1);
    const [lo,hi]=cfg.gripRange;
    return limit((spread*.5+hi)/(hi-lo),0,1);
  };
  const pos=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]];
  const objects=()=>suite&&cfg.rule.kind==='door'?{handle:pos(d.site_xpos,cfg.rule.handle)}:Object.fromEntries(Object.entries(cfg.bodies).map(([k,id])=>[k,pos(d.xpos,id)]));
  const object=()=>suite||zoo||compo?Object.values(objects())[0]:pos(d.xpos,cfg.rules[0].body??cfg.bodies[cfg.rules[0].parent]);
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
  function pseudo(A,n,start,rcond=1e-15){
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
    const cutoff=Math.max(...B.map((row,i)=>Math.abs(row[i])))*rcond;
    return U.map(u=>U.map(v=>u.reduce((s,x,i)=>s+(Math.abs(B[i][i])>cutoff?x*v[i]/B[i][i]:0),0)));
  }
  function inverse(A,n=A.length,start=0,minDet=0){
    let absDet=1;
    const B=matrix(n,2*n);
    let magnitude=0;
    for(let i=0;i<n;i++){
      for(let j=0;j<n;j++)B[i][j]=A[start+i][start+j];
      B[i][n+i]=1;magnitude=Math.max(magnitude,Math.abs(B[i][i]));
    }
    for(let i=0;i<n;i++){
      let k=i;
      for(let j=i+1;j<n;j++)if(Math.abs(B[j][i])>Math.abs(B[k][i]))k=j;
      if(Math.abs(B[k][i])<=magnitude*1e-12)return pseudo(A,n,start,minDet ? .01 : 1e-15);
      if(k!==i)[B[k],B[i]]=[B[i],B[k]];
      const den=B[i][i];absDet*=Math.abs(den);
      for(let j=i;j<2*n;j++)B[i][j]/=den;
      for(let r=0;r<n;r++)if(r!==i){
        const z=B[r][i];for(let j=i;j<2*n;j++)B[r][j]-=z*B[i][j];
      }
    }
    return absDet<minDet?pseudo(A,n,start,.01):B.map(row=>row.subarray(n));
  }
  const J=matrix(6,7),M=matrix(7),K=matrix(6);
  let overLift,goalRot,grip,firstHit,stoveOn,usedStove,policySteps,lastReward;
  function inertia(first){
    if(first){
      for(let i=0;i<6;i++)J[i].set(first.J[i]);
      for(let i=0;i<7;i++)M[i].set(first.M[i]);
    }else{
      mj.mj_jacSite(m,d,jp,jr,ee);
      for(let i=0;i<3;i++){
        const j=i*m.nv+offset;
        J[i].set(jp.GetView().subarray(j,j+7));
        J[i+3].set(jr.GetView().subarray(j,j+7));
      }
      const qM=d.qM,adr=m.dof_Madr,parent=m.dof_parentid;
      for(let i=0;i<7;i++){
        let k=adr[offset+i];
        for(let j=offset+i;j>=offset;j=parent[j])M[i][j-offset]=M[j-offset][i]=qM[k++];
      }
    }
    const Minv=inverse(M),Y=J.map(r=>matVec(Minv,r));
    for(let i=0;i<6;i++)for(let j=0;j<=i;j++)K[i][j]=K[j][i]=dot(J[i],Y[j]);
    return Y;
  }
  function control(goal,sign,first){
    inertia(first);
    const q=first?.q??d.qpos.subarray(offset),v=first?.v??d.qvel.subarray(offset);
    const err=(first?.p??tcp()).map((x,i)=>goal[i]-x).concat(rotationError(goalRot,first?.R??basis()));
    const F=err.map((e,i)=>cfg.kp[i]*e-cfg.kd[i]*(first?.twist[i]??dot(J[i],v)));
    const wrench=matVec(inverse(K,3),F.slice(0,3)).concat(matVec(inverse(K,3,3),F.slice(3)));
    const rest=cfg.arm0.map((p,i)=>10*(p-q[i])-2*Math.sqrt(10)*v[i]);
    const nullPart=matVec(inverse(K),matVec(J,rest)),bias=d.qfrc_bias,ctrl=d.ctrl,bounds=m.actuator_ctrlrange;
    for(let i=0;i<7;i++){
      let torque=bias[offset+i]+dot(M[i],rest);
      for(let j=0;j<6;j++)torque+=J[j][i]*(wrench[j]-nullPart[j]);
      ctrl[i]=limit(torque,bounds[2*i],bounds[2*i+1]);
    }
    grip=limit(grip-cfg.speed*sign,-1,1);
    // Rethink actuates the right finger first. It has asymmetric limits.
    if(compo){
      const [lo,hi]=cfg.gripRange;
      ctrl[7]=.5*(lo+hi)-.5*(hi-lo)*grip;
    }else ctrl[7]=.02*(1+grip);
    ctrl[8]=-ctrl[7];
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
  // LIBERO-X f528726. Keep its geometric tests separate from base LIBERO.
  function boxExtent(R,half){
    return [0,3,6].map(i=>Math.abs(R[i])*half[0]+Math.abs(R[i+1])*half[1]+Math.abs(R[i+2])*half[2]);
  }
  function xCenter(r,p){
    if(r.top!==undefined&&r.bottom!==undefined){
      const top=pos(d.site_xpos,r.top),bottom=pos(d.site_xpos,r.bottom);
      return top.map((v,i)=>(v+bottom[i])/2);
    }
    if(!r.boxes?.length)return p;
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const id of r.boxes){
      const center=pos(d.geom_xpos,id);
      const half=boxExtent(d.geom_xmat.subarray(9*id,9*id+9),pos(m.geom_size,id));
      for(let i=0;i<3;i++){
        lo[i]=Math.min(lo[i],center[i]-half[i]);
        hi[i]=Math.max(hi[i],center[i]+half[i]);
      }
    }
    return lo.map((v,i)=>(v+hi[i])/2);
  }
  function xOrientation(r,R){
    if(r.op!=='uprighton'&&r.op!=='sideon')return true;
    let up;
    if(r.top!==undefined&&r.bottom!==undefined){
      const bottom=pos(d.site_xpos,r.bottom);
      up=pos(d.site_xpos,r.top).map((v,i)=>v-bottom[i]);
    }
    if(!up||Math.hypot(...up)<=1e-6)up=[2,5,8].map(i=>d.xmat[9*r.body+i]);
    let normal=[0,0,1];
    if(R){
      const k=[0,1,2].reduce((a,b)=>Math.abs(R[6+b])>Math.abs(R[6+a])?b:a);
      const n=[R[k],R[k+3],R[k+6]],scale=(n[2]<0?-1:1)/(Math.hypot(...n)+1e-9);
      normal=n.map(v=>v*scale);
    }
    const cosine=dot(up,normal)/Math.hypot(...up);
    return r.op==='uprighton'?cosine>=.8:Math.abs(cosine)<=.3;
  }
  function rule(r){
    if(r.joints){
      const test=i=>r.comparison==='gt'?d.qpos[i]>r.threshold:r.comparison==='ge'?d.qpos[i]>=r.threshold:d.qpos[i]<r.threshold;
      return r.op==='open'||r.op==='turnon'?r.joints.some(test):r.joints.every(test);
    }
    if(r.op==='incontact')return contact(r.a,r.b);
    const p=pos(d.xpos,r.body);
    if(r.site===undefined){
      const b=pos(d.xpos,r.targetBody);
      const center=r.liberoX?xCenter(r,p):p;
      return b[2]<=center[2]&&Math.hypot(center[0]-b[0],center[1]-b[1])<.03&&contact(r.a,r.b)&&xOrientation(r);
    }
    const R=d.site_xmat.subarray(9*r.site,9*r.site+9),s=pos(d.site_xpos,r.site);
    if(r.liberoX&&(r.op==='in'||r.op==='exactin')){
      const center=xCenter(r,p),half=boxExtent(R,r.size);
      if(!center.every((v,i)=>v>=s[i]-half[i]-.02&&v<=s[i]+half[i]+.02))return false;
      const bottom=r.bottom===undefined?p[2]:d.site_xpos[3*r.bottom+2];
      return r.op==='in'||Math.abs(bottom-r.tableZ)<=.04;
    }
    if(r.op==='in'){
      const size=rotate(R,r.size).map(Math.abs);
      return p.every((x,i)=>x>s[i]-size[i]-(i===2?.01:0)&&x<s[i]+size[i]);
    }
    const [x,y,z]=rotate(R,p.map((v,i)=>v-s[i]));
    return Math.abs(x)<r.size[0]&&Math.abs(y)<r.size[1]&&z>r.size[2]-.005&&z<r.size[2]+.1&&
      (!r.a||contact(r.a,r.b))&&xOrientation(r,R);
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
  function zooTerms(r){
    const term=(op,argument,met,destination=argument)=>({op,argument,destination,met});
    const closed=()=>term('close','drawer',d.qpos[r.drawer]>-.01);
    if(r.kind==='drawer'){
      const [,y,z]=pos(d.xpos,r.body);
      return [term('place','hammer',y>.22&&z>.94&&z<1,'drawer'),closed()];
    }
    const pot=pos(d.xpos,r.pot),touching=contact(r.a,r.b);
    if(r.kind==='tool'){
      const cube=pos(d.xpos,r.food);
      return [term('touch','cube',touching,'pot'),term('align','cube',
        Math.hypot(pot[0]-cube[0],pot[1]-cube[1])<.06&&Math.abs(pot[2]-cube[2])<.05,'pot')];
    }
    const i=r.variant,terms=[term('touch','bread',touching,'pot')];
    if([0,4,6].includes(i)){
      const [x,y,z]=pot;
      terms.push(term('place','pot',x>.05-.08&&x<.05+.08&&y>.2-.08&&y<.2+.08&&z>.90&&z<.925,'stove'));
    }else{
      const target=pos(d.xpos,r.serving);
      terms.push(term('place','pot',pot.every((v,j)=>Math.abs(v-target[j])<(j===1?.10:.05)),'serving area'));
    }
    if([0,1,5,7,8].includes(i))terms.push(closed());
    if([2,6].includes(i))terms.push(term('turn on','stove',stoveOn));
    if(i===-1)terms.push(term('used','stove',usedStove));
    if([-1,1,7,8].includes(i))terms.push(term('turn off','stove',!stoveOn));
    return terms;
  }
  function compoTerms(r){
    const p=pos(d.xpos,r.body),hand=tcp();
    const term=(op,met,destination=r.label)=>({op,argument:r.label,destination,met});
    if(r.kind==='Push')return [
      term('push',Math.hypot(p[0]-r.xy[0],p[1]-r.xy[1])<=.03,'goal'),
      term('keep low',p[2]<=r.floor+.1)
    ];
    const inside=v=>v.every((x,i)=>x>r.lo[i]&&x<r.hi[i]);
    if(r.kind==='PickPlace')return [
      term('place',inside(p),'second bin'),
      term('keep gripper near',1-Math.tanh(10*distance(p,hand))>.35)
    ];
    if(r.kind==='Trashcan')return [
      term('drop',inside(p),'trashcan'),
      {op:'withdraw',argument:'gripper',destination:'gripper',met:!inside(hand)}
    ];
    if(r.kind==='Shelf')return [term('place',inside(p),'shelf')];
    throw Error('Unsupported CompoSuite task.');
  }
  const geo=cfg.family==="geomotion"?geoState(cfg,d):null;
  function evaluate(){
    if(geo)return geo.evaluate();
    const terms=compo?compoTerms(cfg.rule):zoo?zooTerms(cfg.rule):suite?suiteTerms(cfg.rule):cfg.rules.map(r=>({op:r.op,argument:r.argument,destination:r.destination,met:rule(r)}));
    return {terms,success:terms.every(x=>x.met)};
  }
  function reset(){
    geo?.reset();
    mj.mj_resetData(m,d);
    for(const [k,v] of Object.entries(cfg.state))if(v.length)d[k].set(v);
    // Some tasks settle under an open-gripper command before the first user action.
    d.time=cfg.time;goalRot=cfg.rotation0.slice();grip=cfg.grip0??0;firstHit=null;
    overLift=false;stoveOn=false;usedStove=false;policySteps=0;lastReward=null;
    mj.mj_forward(m,d);
  }
  // MuJoCo 3.7 and 3.9 return a vector owned by MjData. 3.3 returns a copy.
  const warningView=['3.7.0','3.9.0'].includes(mj.mj_versionString())?d.warning:null;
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
    if(geo&&policySteps>=cfg.maxSteps)throw Error("GeoMotion episode has ended.");
    if(overLift)throw Error('Push ended because the object was lifted too high. Reset this attempt.');
    if(firstHit)throw Error('The task is complete. Reset for another attempt.');
    if(raw.length!==7||!raw.every(Number.isFinite))throw Error('Expected a 7D pose and gripper command.');
    const a=cfg.scale.map((v,i)=>v*limit(raw[i],-1,1));
    // Task Zoo opens the drawer on the first public step of these four
    // variants. Replicate the upstream six control intervals, including
    // its three explicit drawer updates, before checking termination.
    const prime=zoo&&policySteps===0&&[0,1,5,8].includes(cfg.rule.variant);
    for(let k=0;k<(prime?6:1);k++){
      if(k>=3)d.qpos[cfg.rule.drawer]=-.10;
      advance(raw,a);
      // Task Zoo computes reward before updating the stove bit. It then
      // checks task completion again after that update. Export both.
      if(zoo)lastReward=Number(evaluate().success);
      if(zoo&&cfg.rule.kind==='kitchen'){
        stoveOn=d.qpos[cfg.rule.button]>=0;
        usedStove||=stoveOn;
      }
    }
    policySteps++;
    const result=evaluate();
    if(compo){
      // PushSubtask compares the height difference directly in _post_action.
      overLift=cfg.rule.kind==='Push'&&object()[2]-cfg.rule.floor>.1;
      lastReward=Number(result.success);
    }
    if(!suite&&result.success)firstHit=result;
    return result;
  }
  function advance(raw,a){
    let goal;
    for(let s=0;s<cfg.steps;s++){
      // Native robosuite 1.5 uses split stepping, one gripper command
      // per policy step, and updates the reference from achieved orientation.
      // robosuite 1.4.0 leaves one cached OSC update after loading an external
      // initial state. Gravity compensation still uses the current MuJoCo state.
      const first=policySteps===0&&s===0&&(cfg.family==='lib'||geo)?cfg.cachedOSC:null;
      if(suite)mj.mj_step1(m,d);
      else {mj.mj_forward(m,d);if(!first)mj.mj_forward(m,d)}
      if(!s){
        goal=(first?.p??tcp()).map((x,i)=>x+a[i]);
        if(suite||a.slice(3).some(x=>Math.abs(x)>1e-8))goalRot=rotateBy(a.slice(3),first?.R??basis());
      }
      control(goal,suite&&s?0:Math.sign(raw[6]),first);
      if(suite)mj.mj_step2(m,d);else mj.mj_step(m,d);
    }
    // Native bddl_base_domain evaluates before the next mj_forward.
    checkWarnings();
  }
  const dispose=()=>{jp.delete();jr.delete();d.delete();m.delete()};
  if(cfg.family==='hil')return hilDriver({mj,m,d,cfg,index,tcp,fingerIds,basis,objects,limit,distance,
    inertia,J,K,dot,matVec,inverse,rotationError,checkWarnings,dispose});
  reset();
  return {cfg,m,d,index,reset,step,tcp,basis,rotateBy,rotationError,object,objects,opening,evaluate,
    fingerIds,get out(){return overLift},get horizon(){return (compo||Boolean(geo&&!firstHit))&&policySteps>=cfg.maxSteps},get lastReward(){return lastReward},get stoveOn(){return stoveOn},get firstHit(){return firstHit},get gripCommand(){return (1+grip)*.5},
    dispose};
}

export {oscDriver};
