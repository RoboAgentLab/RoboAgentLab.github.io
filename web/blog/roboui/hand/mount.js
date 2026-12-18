import { RAD } from './math.js'

// The Revo model ends at the wrist. Append simulated stand hinges, not
// actuators of the physical hand. Home maps local XYZ onto world YZX.
// MuJoCo composes hinges in body order, giving world Rz(yaw) Ry(pitch) Rx(roll).
export function mountRevo(cfg) {
  if(cfg.robot!=='revo'||cfg.probes||cfg.pair||cfg.leftOnly)return cfg
  const joints=[['yaw','0 1 0',135],['pitch','1 0 0',55],['roll','0 0 1',cfg.free?.roll||55]]
  const afterZ=(tag,items)=>cfg.xml.match(tag)?.[0]+items.join('')
  const jointTag=/<joint [^>]*name="stage_z"[^>]*\/>/
  const motorTag=/<motor [^>]*joint="stage_z"[^>]*\/>/
  if(!jointTag.test(cfg.xml)||!motorTag.test(cfg.xml))throw Error('Test stand missing')
  const bounds=joints.map(([,,n])=>[-n*RAD,n*RAD])
  const xml=cfg.xml.replace(jointTag,afterZ(jointTag,joints.map(([name,axis],i)=>
    '<joint type="hinge" name="stage_'+name+'" axis="'+axis+'" range="'+bounds[i].join(' ')+'" />')))
    .replace(motorTag,afterZ(motorTag,joints.map(([name])=>'<motor name="stage_'+name+'_motor" joint="stage_'+name+'" />')))
  const insert=(values,extra)=>[...values.slice(0,3),...extra,...values.slice(3)]
  return {...cfg,xml,ranges:insert(cfg.ranges,bounds),order:cfg.order.map(id=>id+3),
    start:insert(cfg.start,[0,0,0]),pose:insert(cfg.pose,[0,0,0]),
    kp:insert(cfg.kp,[850,850,850]),inertia:insert(cfg.inertia,[.024,.024,.024]),
    damping:insert(cfg.damping,[10,10,10])}
}

// Columns of the initial palm frame (Y,Z,X) expressed in world coordinates.
export function rotatedFrame([rx,ry,rz]) {
  const [a,b,c]=[rx,ry,rz].map(d=>Math.cos(d*RAD))
  const [s,t,u]=[rx,ry,rz].map(d=>Math.sin(d*RAD))
  return [[c*t*s-u*a,u*t*s+c*a,b*s],[c*t*a+u*s,u*t*a-c*s,b*a],[c*b,u*b,-t]]
}

export const mountBounds=mount=>mount.map((v,i)=>[
  Math.ceil(1000*([.284,-.313,.773][i]-v)-1e-5),
  Math.floor(1000*([.585,.178,1.024][i]-v)+1e-5)
]).concat([[-55,55],[-55,55],[-135,135]])
