import {jog as move,axes} from './direct-motion.js?v=34'
// Independent target angles for the illustrated grasp families, in degrees.
// No task coordinates, object feedback, wrist moves, or grasp policy are used.
const digits={
 straight:[0,1,2,2], long:[0,22,10,5], bent:[0,21,32,17],
 relaxed:[0,34,48,23], reach:[0,48,24,10], cup:[0,46,55,28],
 wrap:[0,58,72,40], small:[0,68,85,54], curl:[0,72,91,62],
 hook:[0,9,87,53], arch:[0,37,80,37], point:[0,54,42,12],
 pad:[0,55,24,6], pinch:[0,43,65,39], rest:[0,14,23,12]
}
const thumb={
 open:[28,-12,6,0,6],ready:[63,-8,16,0,10],pad:[87,-4,35,1,17],
 reach:[87,-11,16,0,6],pinch:[91,1,44,5,32],wrap:[96,6,51,5,43],
 lock:[92,13,67,5,57],side:[45,4,58,7,33],tuck:[35,12,58,10,59],
 oppose:[101,2,23,6,10], round:[93,-8,33,5,23],tip:[94,1,52,2,45]
}
// GRASP IDs follow the annotated hand catalog in Agents for Dexterous Hands.
// Each row sets an independent thumb posture, finger flexions, and splay.
const rows=[
 ['Extend','张开','open','straight',9],
 ['Pre-bend','预弯','ready','rest',4],
 ['Half grip','半握','pad','relaxed',2],
 ['Hook','勾指','open','hook',1],
 ['Pinch','捏合','pinch','pinch pinch bent bent',3],
 ['Full grip','握拳','lock','curl',0],
 ['Large wrap','大直径','reach','relaxed',3],
 ['Small wrap','小直径','lock','small',1],
 ['Mid wrap','中等包握','wrap','wrap',2],
 ['Thumb in','拇指内收','tuck','wrap small small small',0],
 ['Light tool','小工具','side','cup wrap small small',1],
 ['4-finger','四指夹','pad','pad',0],
 ['3-finger','三指夹','pad','point point point curl',0],
 ['2-finger','二指夹','pad','point point curl curl',1],
 ['Pad pinch','指腹捏','pad','pad long rest rest',9],
 ['Disk hold','圆盘包握','reach','bent',8],
 ['Ball hold','球形包握','round','cup wrap wrap cup',10],
 ['Disk pinch','圆盘捏','oppose','long',1],
 ['Ball pinch','球形捏','reach','reach reach point reach',12],
 ['Tripod','三指捏','pinch','pinch pinch relaxed cup',3],
 ['Fixed hook','固定钩握','open','arch hook hook hook',1],
 ['Lateral','侧捏','side','curl small small small',0],
 ['Index out','食指伸直','side','straight wrap wrap wrap',0],
 ['Extended','伸展握','ready','long',3],
 ['Distal','远端握','oppose','point',1],
 ['Writing','执笔','tip','arch pinch small curl',2],
 ['Tripod II','三指变式','pinch','point pinch cup wrap',6],
 ['Parallel','平行伸展','tuck','straight',0],
 ['Adduction','内收夹','open','long long hook small',-6],
 ['Tip pinch','指尖捏','tip','pinch long bent rest',11],
 ['Side tripod','侧三指','side','pinch hook small curl',3],
 ['4-finger ball','四指球握','round','pinch cup cup cup',10],
 ['Quadpod','四点捏','pinch','point point pinch small',7],
 ['3-finger ball','三指球握','round','arch arch pinch curl',10],
 ['Stick','棒状物','side','hook small small small',0],
 ['Palmar','掌心握','ready','point point cup cup',0],
 ['Ring','环握','tip','straight straight straight pinch',4],
 ['Ventral','腹侧握','tuck','straight relaxed wrap wrap',0],
 ['Pincer','钳捏','side','pad long bent bent',6]
]
const power=[1,2,3,4,5,10,11,15,17,18,19,26,28,30,31]
const hybrid=[16,21,23,25,29,32]
export function grasps({ranges},zh=false){
  const wave=ranges.length===22
  if(!wave&&ranges.length!==21)throw Error('Unknown joint layout')
  return rows.map(([en,cn,op,pattern,spread],i)=>{
    const types=pattern.split(' '),v=[]
    for(let j=0;j<4;j++){
      const [,flex,pip,dip]=digits[types[j]||types[0]]
      if(wave&&j===3)v.push(Math.round(pip*.115))
      v.push(spread*[1,.25,-.35,-1][j],flex,pip,dip)
    }
    const [fe,aa,mcp,side,ip]=thumb[op]
    if(wave)v.push(fe,aa,mcp,side,ip)
    else v.push(fe*.75,Math.max(0,fe*.59+aa),mcp,Math.max(0,29+side+ip*.21),ip)
    const id=i-5,category=i<6?'basic':power.includes(id)?'power':hybrid.includes(id)?'hybrid':'precision'
    const deg=v.map((x,j)=>Math.max(ranges[j][0],Math.min(ranges[j][1],Math.round(x*100)/100)))
    return {id:i<6?'B'+(i+1):String(id),label:zh?cn:en,category,deg}
  })
}

// Map the workbench's directional jogs to a single pose command. A jog
// cannot spill into the other hand when the wrists have different poses.
export const jogs=[
 ['Fwd','前进','W',0,1],['Back','后退','S',0,-1],['Rot X+','旋 X+','I',3,1],['Rot X−','旋 X−','K',3,-1],
 ['Left','左移','A',1,1],['Right','右移','D',1,-1],['Rot Y+','旋 Y+','J',4,1],['Rot Y−','旋 Y−','L',4,-1],
 ['Up','上升','Q',2,1],['Down','下降','E',2,-1],['Rot Z+','旋 Z+','U',5,1],['Rot Z−','旋 Z−','O',5,-1]
]
export function jog(key,mm,deg,state,details,hand,pending=null){
  const row=jogs.find(r=>r[2]===key)
  if(!row||![mm,deg].every(n=>Number.isFinite(n)&&n>0&&n<=180))throw Error('step')
  const amount=row[4]*(row[3]<3?mm:deg)
  return move(state,details,hand,axes[row[3]],amount,pending)
}
export function consoleAction(action,hand,pair){
  const a={...action,via:'workbench'}
  if(pair&&a.type!=='wait')a.hand=hand
  return a
}
