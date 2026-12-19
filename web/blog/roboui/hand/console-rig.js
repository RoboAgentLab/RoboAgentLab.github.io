// Build a read-only kinematic snapshot, limited to palm descendants.
// Never move the live rig, step the task, or expose object/score state.
export function consoleRig({mj,m,cfg,revo,d:live}){
  const {bodies,palm,pair,leftOnly,order,tips}=cfg
  const d=new mj.MjData(m)
  try{
    d.qpos.set(live.qpos)
    const span=revo?27:29
    const anchors=m.jnt_qposadr,link=m.jnt_bodyid,parent=m.body_parentid
    const extract=(base,shift)=>{
      const rows=[],seen=new Set([base])
      const joints=order.map((id,n)=>({n,j:anchors.indexOf(id+shift)}))
      for(const {j} of joints){
        if(j<0)throw Error('Unknown hand joint')
        d.qpos[anchors[j]]=0
      }
      mj.mj_kinematics(m,d)
      const at=(xs,id,n=3)=>Array.from(xs.subarray(n*id,n*(id+1)))
      for(let id=base;id<m.nbody;id++){
        if(id!==base&&!seen.has(parent[id]))continue
        seen.add(id)
        const axes=joints.filter(({j})=>link[j]===id).map(({j,n})=>({
          n,at:at(d.xanchor,j),axis:at(d.xaxis,j)
        }))
        rows.push({id,p:id===base?null:parent[id],origin:at(d.xpos,id),r:at(d.xmat,id,9),axes})
      }
      if(rows.flatMap(row=>row.axes).length!==order.length)throw Error('Incomplete hand rig')
      const ends=shift?tips.map(i=>bodies.indexOf(bodies[i].replace('right_','left_'))):tips
      if(!ends.every(i=>seen.has(i)))throw Error('Incomplete fingertip mapping')
      return {rows,tips:ends,root:base}
    }
    const tree={[leftOnly?'left':'right']:extract(palm,0)}
    if(pair)tree.left=extract(pair.palm,span)
    return tree
  }finally{d.delete()}
}

// With axes taken at neutral, composing each joint's rotation about its
// original anchor transports descendants to the requested target pose.
export function forward(T,{rows},deg){
  const map=new Map(),anchors=[]
  for(const {id,p,origin,r,axes} of rows){
    const shift=p===null?new T.Matrix4():map.get(p).shift.clone()
    for(const {n,at,axis} of axes){
      const point=new T.Vector3(...at)
      anchors[n]=point.clone().applyMatrix4(shift)
      shift.multiply(new T.Matrix4().makeTranslation(...at))
        .multiply(new T.Matrix4().makeRotationAxis(new T.Vector3(...axis),deg[n]*Math.PI/180))
        .multiply(new T.Matrix4().makeTranslation(...point.negate().toArray()))
    }
    const local=new T.Matrix4().set(
      r[0],r[1],r[2],origin[0],r[3],r[4],r[5],origin[1],r[6],r[7],r[8],origin[2],0,0,0,1)
    map.set(id,{shift,world:shift.clone().multiply(local)})
  }
  return {map,anchors}
}
