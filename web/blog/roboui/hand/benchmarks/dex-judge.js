// State machines ported from DexJoCo 1.1, src/dexjoco/envs (MIT).
// Called exactly once per 20 ms control tick. Never advance on a UI redraw.
import {clip, inv, length, local, mat, pos, RAD, rot, sub, world} from '../math.js'

const triple=(a,id)=>a.subarray(id*3,id*3+3)
const contains=(v,lo,hi,margin=0)=>v.every((x,i)=>x>=lo[i]-margin&&x<=hi[i]+margin)
const touches=(contacts,a,b)=>contacts.some(([x,y])=>x===a&&y===b||x===b&&y===a)
const center=(d,obj)=>world(d,obj.body,obj.pos)
const axis=(d,obj)=>rot(mat(d,obj.body),rot(obj.rotation,[0,0,1]))

export class DexJudge {
  constructor(cfg,d) {
    this.cfg=cfg
    this.d=d
    this.r=cfg.ref
    this.stable=0
    this.pressed=[]
    this.entered=[]
    this.animation=0
    this.depth=0
    this.previous=cfg.ref.previous_face_z
    this.history=[]
    this.pinches=0
    this.illegalCount=0
    this.spray=0
    this.metrics={success:false}
  }
  substep() {
    if(this.r.face_geom_id===undefined)return
    const z=this.d.geom_xpos[3*this.r.face_geom_id+2]
    this.history.push((z-this.previous)/.02)
    if(this.history.length>12)this.history.shift()
    this.previous=z
  }
  sustain(ok,required,extra={}) {
    this.stable=ok?this.stable+1:0
    return {...extra,stable:this.stable,required,success:this.stable>=required}
  }
  update(mj) {
    const {d,cfg,r}=this
    const site=id=>triple(d.site_xpos,id)
    const sensor=k=>d.sensordata[cfg.signals[k]]
    const vec=k=>d.sensordata.slice(cfg.signals[k],cfg.signals[k]+3)
    switch(cfg.native) {
      case 'click_mouse': {
        const [x,y,z]=sub(vec('mouse_pos'),center(d,r.mousepad))
        const inside=x*x+y*y<=r.mousepad_radius**2&&Math.abs(z)<=.05
        const travel=sensor('mouse_joint0_pos')-r.mouse_joint_initial
        if(inside&&travel>.001)this.blue=true
        return this.sustain(this.blue&&inside,10,{inside,blue:!!this.blue,travel})
      }
      case 'water_plant': {
        const [x,y,z]=sub(site(r.ref_site_id),pos(d,r.plant_body_id))
        const inside=x*x+y*y<=.2**2&&Math.abs(z)<=.2
        const v=sensor('spray_joint_0_pos')
        if(v<.25)this.pulled=false
        if(v>.34&&!this.pulled){this.pulled=true;this.spray=30}
        const cone=this.spray>0
        if(cone)this.spray--
        return this.sustain(inside&&this.pulled,30,{inside,cone,pulled:!!this.pulled,
          failure:this.pulled&&!inside?'off_target':undefined})
      }
      case 'fold_glasses': {
        const [x,y,z]=sub(vec('glass_pos'),r.box)
        const inside=Math.abs(x)<=.145&&Math.abs(y)<=.145&&z>=-.045&&z<=.0275
        const folded=[0,1].filter(i=>sensor('glass_joint_'+i+'_pos')>1.1).length
        return this.sustain(inside&&folded===2,50,{inside,folded})
      }
      case 'pick_bucket': {
        const corners=r.bucket_site_ids.map(site)
        const extremes=op=>[0,1,2].map(i=>op(...corners.map(v=>v[i])))
        const inside=contains(vec('boxed_food_0_pos'),extremes(Math.min),extremes(Math.max))
        const lift=Math.min(...r.initial_bottom_heights.map((z,i)=>corners[i*2][2]-z))
        return {inside,lift,success:inside&&lift>=.15}
      }
      case 'pinch_tongs': {
        const v=sensor('tongs_joint_0_pos')
        if(v<=-.07&&this.open){this.open=false;this.pinches++}
        if(v>=.1)this.open=true
        const lifted=vec('tongs_pos')[2]>=r.lift_z
        return this.sustain(lifted&&this.pinches>=3,30,{lifted,pinches:this.pinches,open:!!this.open})
      }
      case 'hammer_nail': {
        const hit=d.contacts.some(([a,b])=>r.hammer_geom_ids.includes(a)&&r.nail_geom_ids.includes(b)
          ||r.hammer_geom_ids.includes(b)&&r.nail_geom_ids.includes(a))
        const velocity=Math.min(...this.history)
        if(hit&&this.history.length&&velocity<-.02) {
          this.depth=Math.min(.0726,this.depth+.008*Math.min(3,Math.abs(velocity)/.02))
          const p=r.nail_initial_position.slice()
          p[2]-=this.depth
          d.mocap_pos.set(p,r.nail_mocap_id*3)
          d.mocap_quat.set(r.orig_nail_quat,r.nail_mocap_id*4)
          mj.mj_forward()
        }
        return {hit,depth:this.depth,success:this.depth>=.04}
      }
      case 'bimanual_assembly':
        return this.sustain(touches(d.contacts,r.bottom_geom_id,r.peg_geom_id),30)
      case 'bimanual_microwave_cook': {
        const inside=contains(local(d,r.microwave_body_id,vec('hot_dog_pos')),r.interior_min,r.interior_max,.01)
        const closed=Math.abs(d.qpos[r.door_qpos_id])<.01
        const start=d.contacts.some(([a,b,dist])=>dist<=0&&(a===r.start_button_id||b===r.start_button_id))
        return {inside,closed,start,success:inside&&closed&&start}
      }
      case 'bimanual_photograph': {
        const v=sub(site(r.view_site_id),center(d,r.region))
        const [x,y,z]=inv(r.region.rotation,inv(mat(d,r.region.body),v))
        const inside=Math.hypot(x,y)<=.16&&Math.abs(z)<=.1
        const direction=axis(d,r.axis)
        const angle=Math.acos(clip(direction[0]/length(direction),-1,1))/RAD
        const shutter=d.contacts.some(([a,b])=>a===r.shutter_geom_id&&!r.camera_geom_ids.includes(b)
          ||b===r.shutter_geom_id&&!r.camera_geom_ids.includes(a))
        return {inside,angle,shutter,success:inside&&angle<=10&&shutter}
      }
      case 'bimanual_unlock_ipad':return this.unlock(d.contacts)
      case 'bimanual_hanoi':return this.hanoi(site)
      default:throw Error('Unknown DexJoCo task')
    }
  }
  unlock(contacts) {
    const {r}=this
    const pressed=r.button_ids.filter(key=>contacts.some(([a,b])=>
      key===a&&r.fingertip_ids.includes(b)||key===b&&r.fingertip_ids.includes(a))).sort((a,b)=>a-b)
    for(const id of pressed) {
      if(this.entered.length===r.password.length)break
      if(this.pressed.includes(id))continue
      const digit=r.button_ids.indexOf(id)
      if(digit!==r.password[this.entered.length])
        return {failure:'wrong_digit',success:false,entered:[],wrong:digit}
      this.entered.push(digit)
    }
    this.pressed=pressed
    if(this.entered.length===r.password.length)this.animation++
    return this.sustain(this.animation>=30,10,{entered:this.entered.slice(),animation:this.animation,
      pressed:pressed.map(id=>r.button_ids.indexOf(id))})
  }
  hanoi(site) {
    const {d,r}=this
    const disks=r.disk_body_ids.map(b=>pos(d,b))
    const still=r.disk_dof_ids.map(i=>length(d.qvel.subarray(i,i+6))<=.35)
    const base=pos(d,r.base_body_id)[2]+r.base_upper_top_z
    const towers=[[],[],[]]
    let table=false,wrong
    disks.forEach(([x,y,z],i)=>{
      const distances=r.post_site_ids.map(p=>Math.hypot(x-site(p)[0],y-site(p)[1]))
      const nearest=Math.min(...distances)
      if(nearest<=.04)towers[distances.indexOf(nearest)].push(i)
      else if(z<=base+.06)table=true
    })
    const settled=tower=>{
      let z=base
      return tower.every(i=>{
        const error=Math.abs(disks[i][2]-(z+r.disk_half_heights[i]))
        z+=2*r.disk_half_heights[i]
        return still[i]&&error<=.012
      })
    }
    for(const [post,tower] of towers.entries()) {
      tower.sort((i,j)=>disks[i][2]-disks[j][2])
      if(!wrong&&tower.some((i,j)=>j&&tower[j-1]>i)&&settled(tower))wrong='illegal_stack_'+'ABC'[post]
    }
    if(!wrong&&table&&still.every(Boolean))wrong='disk_on_table'
    this.illegalCount=wrong?(this.wrong===wrong?this.illegalCount+1:1):0
    this.wrong=wrong
    const failure=this.illegalCount>=10?wrong:undefined
    return this.sustain(!failure&&towers[2].join('')==='012'&&settled(towers[2]),20,{towers,failure})
  }
}
