// Independent tabletop reconstructions of the published RevoBench goals.
// Coordinates and object dynamics below belong to this port. No recorded trajectory
// or success label is used by the controller or the judge.
import { RAD, add, length, mix, pos, scale, sub } from './math.js'

import { rotatedFrame } from './mount.js?v=28'
import {checkDesk} from './revo-desktop.js?v=34'
import {checkPanel} from './revo-panel.js?v=34'
import {diceGrasps} from './revo-dice.js?v=32'
import {checkPot,potParts} from './revo-pot.js?v=31'
import {checkObject} from './revo-objects.js?v=34'
import {leftRig} from './revo-bimanual.js?v=28'
import { stationNames, leftTasks, mechanism, arcCenter, checkHinge } from './revo-stations.js?v=34'
export const fixtureIds=['rotate_knob','lift_kettle_lid','lift_pot_lid',...Object.keys(stationNames)]
const fingers=['thumb','index','middle','ring','little']
const center=[.475,-.17,.796]
const surface='group="3" contype="1" conaffinity="262143" solref=".004 1" solimp=".95 .99 .0005" friction="1 .001 .0001" condim="3"'
const cylinder=(name,size,z=0)=>'<geom name="'+name+'" type="cylinder" size="'+size+
  '" pos="0 0 '+z+'" '+surface+'/>'

// Stationary kettle fittings in the base frame. Both renderer and physics
// use these centre lines, even when a finger strays away from the lid.
export const fittings=[
  [.054,.024,.097,.048,.017,.013],
  [.097,.048,.125,.079,.013,.010],
  [-.066,.060,-.108,.063,.009,.009],
  [-.108,.063,-.111,.020,.009,.009],
  [-.111,.020,-.066,.016,.009,.009]
]
export function kettlePoint(r,z){return [Math.cos(1.1)*r,Math.sin(1.1)*r,z]}
function hardware() {
  return fittings.map(([r,z,x,h,a,b],i)=>{
    const endpoints=kettlePoint(r,z).concat(kettlePoint(x,h)).join(' ')
    return '<geom name="fitting'+i+'" type="capsule" size="'+(a+b)/2+'" fromto="'+endpoints+'" '+surface+'/>'
  }).join('')
}

// Calibrated tendon synergies, interpolated only from joint targets. Finger
// closure is independent of the fixture's position, speed and contact state.
function grasps(cfg) {
  const speeds=cfg.robot==='sharpa'?[49,78,86,68,49]:[100,100,94,80,76]
  const off=cfg.robot==='sharpa'?12:3
  const stops=[0,50,80,100]
  const byJoint=cfg.grasps[0].map((_,j)=>{
    const name=cfg.joints[cfg.order.indexOf(off+j)]?.replace('pinky','little')
    const digit=fingers.findIndex(f=>name?.startsWith('right_'+f+'_'))
    if(digit<0)throw Error('Unknown finger')
    return speeds[digit]
  })
  return stops.map(x=>byJoint.map((v,j)=>{
    const p=x<=80?v*x/80:v+(x-80)*Math.min(.35,(100-v)/20)
    const i=p<=50?0:p<=80?1:2, f=(p-stops[i])/(stops[i+1]-stops[i])
    return cfg.grasps[i][j]*(1-f)+cfg.grasps[i+1][j]*f
  }))
}

export function fixture(cfg,id,team=false,leftOnly=false) {
  if(leftOnly&&(team||!leftTasks.includes(id)))throw Error('Unsupported left hand profile')
  if(!fixtureIds.includes(id))return cfg
  if(cfg.pin||cfg.probes||cfg.bodies.at(-2)!=='blue_cup'||cfg.bodies.at(-1)!=='white_cup')throw Error('Wrong stand')
  const grip=id==='double_dice_reorient'?diceGrasps(cfg):grasps(cfg)
  const anchor=leftOnly?[center[0],-center[1],center[2]]:center
  if(leftOnly)cfg=leftRig(cfg,id)
  if(Object.hasOwn(stationNames,id))return mechanism({...cfg,grasps:grip},id,anchor,surface,team)
  const dial=id==='rotate_knob', pot=id==='lift_pot_lid'
  const rise=dial ? .020 : .093
  const origin=add(anchor,[0,0,rise])
  const joint=dial?'type="hinge" range="-.93 .93" stiffness=".026" damping=".004"':
    'type="slide" range="0 .105" damping="1.1" solreflimit=".004 1"'
  const moving=dial?'knob':'lid', fixed=dial?'panel':pot?'stockpot':'kettle'
  const parts=pot?potParts(origin,cylinder,surface):'<body name="'+moving+'" pos="'+origin.join(' ')+'">'+
    '<joint name="spindle" axis="0 0 1" '+joint+'/>'+
    '<inertial pos="0 0 0" mass=".072" diaginertia=".000084 .000084 .000042"/>'+
    (dial?cylinder('handle','.033 .051'):cylinder('handle','.033 .060',-.006)+cylinder('cover','.073 .004',-.070))+'</body>'+
    '<body name="'+fixed+'" pos=".475 '+anchor[1]+' .735">'+
    (dial?cylinder('pedestal','.066 .003',.003)+cylinder('shaft','.015 .012',.018):cylinder('pot','.071 .04',.04)+hardware())+'</body>'
  const a=cfg.xml.indexOf('<body name="blue_cup"'), b=cfg.xml.indexOf('</worldbody>',a)
  if(a<0||b<a)throw Error('Fixture mount missing')
  const xml=cfg.xml.slice(0,a)+parts+cfg.xml.slice(b)
  const dofs=cfg.kp.length
  return {...cfg,xml,bodies:cfg.bodies.slice(0,-2).concat(moving,fixed),
    fixture:id,origin,rise,passive:1,mount:add(cfg.mount,[0,0,rise]),
    start:cfg.start.slice(0,dofs).concat(0),grasps:grip,
    inertia:cfg.inertia.slice(0,dofs).concat(0),
    damping:cfg.damping.slice(0,dofs).concat(dial ? .004 : 1.1),sdf:[]}
}

// A dial uses a fixed tool centre. Turning the tool moves the palm in an
// arc. Its orientation is an input, never read back from the dial joint.
export function toolPath(rig,offset,rotation,leftOffset=offset,leftRotation=rotation,hand='both') {
  const {cfg,bounds,revo}=rig
  const count=Math.max(1,Math.ceil(length(sub(rotation,rig.rotation))),
    Math.ceil(length(sub(offset,rig.offset))/4),
    cfg.pair?Math.ceil(length(sub(leftRotation,rig.leftRotation))):0,
    cfg.pair?Math.ceil(length(sub(leftOffset,rig.leftOffset))/4):0)
  const spacing=cfg.free?.spacing||0
  const rightCenter=add(cfg.origin,[0,-spacing,0]),leftCenter=add(cfg.origin,[0,spacing,0])
  const path=[rig.target]
  let peak=0
  for(let i=1;i<=count;i++){
    const angles=mix(rig.rotation,rotation,i/count)
    const mm=mix(rig.offset,offset,i/count),yaw=angles[2]*RAD
    const [x,y,z]=sub(cfg.mount,rightCenter), c=Math.cos(yaw), s=Math.sin(yaw)
    let base=cfg.pivot?arcCenter(cfg,angles):add(cfg.origin,[c*x-s*y,s*x+c*y,z])
    if(cfg.free?.pivot){
      const [ey,ez,ex]=rotatedFrame(angles)
      base=add(rightCenter,add(scale(ex,x),add(scale(ey,y),scale(ez,z))))
    }
    const palm=add(base,scale(mm,.001))
    const wrist=sub(palm,cfg.mount).map(x=>1000*x)
    if(wrist.some((x,k)=>x<bounds[k][0]-1e-6||x>bounds[k][1]+1e-6))throw Error('reach')
    const prev=path.at(-1), goal=prev.slice()
    if(hand!=='left'){
      if(revo)goal.splice(0,6,...add(scale(wrist,.001),[0,0,cfg.rise]),...scale(angles,RAD).reverse())
      else if(cfg.leftOnly)goal.splice(34,7,...rig.ik(palm,angles,prev.slice(34,41)))
      else goal.splice(5,7,...rig.ik(palm,angles,prev.slice(5,12)))
      for(let k=revo?3:cfg.leftOnly?34:5;k<(revo?6:cfg.leftOnly?41:12);k++)peak=Math.max(peak,Math.abs(goal[k]-prev[k]))
    }
    if(cfg.pair&&hand!=='right'){
      const turns=mix(rig.leftRotation,leftRotation,i/count)
      const travel=mix(rig.leftOffset,leftOffset,i/count)
      const [ey,ez,ex]=rotatedFrame(turns)
      const left=add(add(leftCenter,scale(travel,.001)),add(scale(ex,x),add(scale(ey,-y),scale(ez,z))))
      const delta=sub(left,cfg.pair.mount)
      if(Math.abs(delta[1]*1000)>bounds[1][1]+1e-6||[0,2].some(k=>
        1000*(delta[k]-(k===2?cfg.rise:0))<bounds[k][0]-1e-6||
        1000*(delta[k]-(k===2?cfg.rise:0))>bounds[k][1]+1e-6))throw Error('reach')
      if(revo)goal.splice(27,6,...delta,...scale(turns,RAD).reverse())
      else goal.splice(34,7,...rig.ik(left,turns,prev.slice(34,41),true))
      for(let k=revo?30:34;k<(revo?33:41);k++)peak=Math.max(peak,Math.abs(goal[k]-prev[k]))
    }
    path.push(goal)
  }
  // Bound the target velocity even at peak smoothstep slope (1.5).
  return {path,ticks:Math.ceil(1.5*peak*count/.00035/5)*5}
}

function poseOK(cfg,d) {
  for(let j=0;j<4;j++) {
    const first=cfg.robot==='sharpa'&&j===3?13:4*j
    const [mcp,pip,dip]=[1,2,3].map(k=>d.qpos[cfg.order[first+k]])
    if(mcp<-.030001 || dip>1.150001 || dip-pip>.250001)return false
  }
  return true
}

export class FixtureScore {
  constructor(task) {
    this.task=task
    this.phase='grasp'
    this.outcome='running'
    this.height=this.angle=this.held=this.clearance=this.peak=0
    this.required=150
    this.lifted=false
    this.turnSamples=0
    this.turnContact=[0,0,0,0,0]
    this.grasped=false
    this.returned=false
  }
  change(phase,ms) { this.phase=phase;this.held=0;this.required=ms }
  update(cfg,d,c) {
    const k=cfg.kp.length, velocity=Math.abs(d.qvel[k])
    const palm=Array.from(pos(d,cfg.palm))
    const force=c.objectLoad,stable=force.map(f=>f>=.05)
    const contact=stable[0]&&stable.slice(1).some(Boolean)
    const loaded=stable.every(Boolean)
    this.peak=Math.max(this.peak,...force)
    if(cfg.free?.desktop)return checkDesk(this,cfg,d,c)
    if(cfg.free?.panel)return checkPanel(this,cfg,d,c)
    if(cfg.free)return checkObject(this,cfg,d,c,contact)
    if(cfg.pivot)return checkHinge(this,cfg,d,c,contact)
    this.height=1000*d.qpos[k]
    if(this.task==='lift_pot_lid')return checkPot(this,c,velocity)
    if(this.task==='lift_kettle_lid'){
      if(this.phase==='grasp') {
        this.held=contact&&this.height>=60&&velocity<.012?this.held+5:0
        if(this.held>=this.required){this.lifted=true;this.change('lower',250)}
      } else if(this.phase==='lower') {
        // A free fall from the top cannot substitute for lowering the lid.
        if(!contact&&this.height>8){this.lifted=false;this.change('grasp',150);return}
        this.held=this.height<2&&velocity<.008&&c.nested?this.held+5:0
        if(this.held>=this.required)this.outcome='success'
      }
      return
    }
    this.height=0
    this.angle=d.qpos[k]/RAD
    const natural=poseOK(cfg,d)
    if(this.phase==='grasp'){
      this.held=loaded&&natural&&Math.abs(this.angle)<5&&velocity<.15?this.held+5:0
      if(this.held>=this.required){
        this.change('turn',200)
        this.grasped=true
        this.turnSamples=0
        this.turnContact=[0,0,0,0,0]
        this.startAngle=this.top=this.angle
      }
    }else if(this.phase==='turn') {
      if(!contact||!natural||this.angle<this.top-4||this.angle>42) {
        this.grasped=false
        this.change('grasp',150)
        return
      }
      this.top=Math.max(this.angle,this.top)
      if(this.angle>this.startAngle+.5&&this.angle<33){
        this.turnSamples++
        this.turnContact=this.turnContact.map((a,i)=>a+Number(stable[i]))
      }
      const shared=this.turnSamples>=20&&this.turnContact.every(v=>v>=.8*this.turnSamples)
      this.held=shared&&loaded&&Math.abs(this.angle-35)<=2&&velocity<.06?this.held+5:0
      if(this.held>=this.required){
        this.change('release',300)
        this.heldAngle=this.angle
        this.palmAtTarget=palm
      }
    }else {
      this.clearance=length(sub(palm,this.palmAtTarget))*1000
      if(this.phase==='release') {
        // Reject hand-driven return and late release near the rest position.
        if(this.angle<29||this.angle>41) { this.grasped=false;this.change('grasp',150);return }
        if(!c.touching) { this.releaseAngle=this.angle;this.change('withdraw',300) }
      }
      if(this.phase==='withdraw'){
        if(c.touching){this.change('grasp',150);this.grasped=false;return}
        this.returned=Math.abs(this.angle)<1&&velocity<.04
        this.held=this.returned&&this.clearance>=50?this.held+5:0
        if(this.held>=this.required)this.outcome='success'
      }
    }
  }
  get achieved(){return this.outcome==='success'}
}
