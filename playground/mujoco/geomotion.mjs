// Predicate state follows libero_rotation_planning/envs.py. Only native
// 20 Hz observations update history. Drawing/camera/toolbar events are inert.
function geoEvaluator(cfg) {
  const s=cfg.rp, rad=Math.PI/180;
  const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
  const axis=(m,i)=>[m[i],m[i+3],m[i+6]];
  const extents=(m,b)=>[0,3,6].map(i=>Math.abs(m[i])*b[0]+Math.abs(m[i+1])*b[1]+Math.abs(m[i+2])*b[2]);
  function inside({p,m},c){
    const [lo,hi]=c.object_bounds;
    for(let n=0;n<8;n++){
      const v=lo.map((x,i)=>(n>>i)&1?hi[i]:x);
      const w=p.map((x,i)=>x-c.center[i]+dot(m.slice(3*i,3*i+3),v));
      if(c.half_extents.some((r,i)=>Math.abs(dot(w,axis(c.frame,i)))>r))return false;
    }
    return true;
  }
  function placed(k,b,contacts,v){
    const g=s.goals[k],{p,m}=b[k],j=s.vel[k];
    if(p.some((x,i)=>Math.abs(x-g.position[i])>g.position_tolerance[i]))return false;
    if(g.axis!=null){
      const c=dot(axis(m,g.axis),g.axis_target);
      if(Math.acos(Math.max(-1,Math.min(1,g.axis_sign_equivalent?Math.abs(c):c)))>g.axis_tolerance_deg*rad)return false;
    }
    if(g.up_target&&dot(axis(m,2),g.up_target)<Math.cos(12*rad))return false;
    if(g.horizontal_axis_tolerance_deg!=null&&Math.abs(m[6+g.axis])>Math.sin(g.horizontal_axis_tolerance_deg*rad))return false;
    if(g.containment&&!inside(b[k],g.containment))return false;
    if(Math.hypot(v[j],v[j+1],v[j+2])>=.025||Math.hypot(v[j+3],v[j+4],v[j+5])>=.25)return false;
    const obj=s.collision[k];
    let support=false;
    for(const [a,c,dist] of contacts){
      const ownA=obj.includes(a),ownC=obj.includes(c);
      if(ownA===ownC)continue;
      const other=ownA?c:a;
      if(s.robot.includes(other))return false;
      if(dist<.001&&(!g.support.length||g.support.includes(other)))support=true;
    }
    return support;
  }
  let previousX,passed,raised,disturbed,since,last,cached;
  function reset(){
    previousX=s.x0;
    passed=raised=disturbed=false;
    last=since=cached=null;
  }
  function update(t,b,q,v,contacts){
    if(last!=null&&t<last)reset();
    if(t===last)return cached;
    for(const [k,r] of Object.entries(s.protected_objects||{})){
      const {p,m}=b[k],a=r.position;
      if(Math.acos(Math.min(1,Math.max(-1,m[8])))>(r.max_tilt_deg??15)*rad||
        Math.hypot(p[0]-a[0],p[1]-a[1])>(r.max_displacement_m??.03)||p[2]<a[2]-.05)disturbed=true;
    }
    if(s.slide_only){
      const {p,m}=b[s.slide_only.object];
      if(p[2]>s.slide_only.max_center_z||m[8]<Math.cos(15*rad))raised=true;
    }
    let clear=true;
    if(s.gate){
      const g=s.gate,{p,m}=b[g.object],x=p[0]-g.plane_x;
      const [dx,dy,dz]=extents(m,g.object_half_extents);
      if(previousX!=null&&previousX<=0&&x>0&&Math.abs(p[1]-g.center_y)+dy<g.half_width&&
        p[2]-dz>g.floor_z&&p[2]+dz<g.ceiling_z)passed=true;
      previousX=x;
      clear=g.full_clearance_m==null||p[0]-dx>g.plane_x+g.full_clearance_m;
    }
    const terms=cfg.rules.map(({op,argument,destination})=>{
      let met;
      switch(op){
        case 'rpplaced':met=placed(argument,b,contacts,v);break;
        case 'rpclosed':met=s.closed.every(([i,j,tol])=>Math.abs(q[i])<=tol&&Math.abs(v[j])<=(s.closed_joint_max_velocity??.05));break;
        case 'rpthrough':met=passed&&clear;break;
        case 'rpsliding':met=!raised;break;
        case 'rppreserved':met=!disturbed;break;
        default:throw Error('Unknown GeoMotion rule: '+op);
      }
      return {op,argument,destination,met};
    });
    since=terms.every(x=>x.met)?(since??t):null;
    last=t;
    cached={terms,success:since!=null&&t-since>=.5-1e-9};
    return cached;
  }
  reset();
  return {reset,update};
}

function geoState(cfg,d){
  const judge=geoEvaluator(cfg);
  const bodies=Object.entries(cfg.bodies);
  return {
    reset:judge.reset,
    evaluate(){
      const b={};
      for(const [k,i] of bodies)b[k]={p:d.xpos.subarray(3*i,3*i+3),m:d.xmat.subarray(9*i,9*i+9)};
      const a=d.contact,cs=[];
      try{
        for(let j=0;j<d.ncon;j++){
          const c=a.get(j);
          try{cs.push([c.geom1,c.geom2,c.dist])}finally{c.delete()}
        }
      }finally{a.delete()}
      return judge.update(d.time,b,d.qpos,d.qvel,cs);
    },
  };
}
export {geoState,geoEvaluator};
