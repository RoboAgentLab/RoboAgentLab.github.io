import { clip } from './math.js'

// A column spans [i, i+1) with its joint at i+.5. While the pointer is
// inside, let the user adjust that joint vertically. On leaving, recover
// the value closest to the column centre, even across coalesced events.
export function sampleStroke(pen, x, y, set) {
  if(!Number.isFinite(x)||!Number.isFinite(y))return
  const [a,b]=pen.last??[x,y]
  const last=Math.floor(x), step=Math.sign(x-a)
  for(let i=Math.floor(a);;i+=step) {
    const t=x===a?1:clip((i+.5-a)/(x-a),0,1)
    const distance=Math.abs(a+t*(x-a)-(i+.5))
    if(i!==pen.nearest?.i||distance<=pen.nearest.distance+1e-8) {
      pen.nearest={i,distance,value:b+t*(y-b)}
    }
    if(i===last){
      set(i,y)
      break
    }
    set(i,pen.nearest.value)
  }
  pen.last=[x,y]
}
