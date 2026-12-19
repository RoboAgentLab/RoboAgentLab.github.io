// Independent MuJoCo reconstruction of RevoBench's Pot skill. Keep the 60 mm
// travel, three distal forces, two travel fractions and final release test.
// The controller can drive the hand only. The lid is a passive slider.
export const potLoops=[-1,1].flatMap(sign=>{
  const at=(x,y,z)=>[sign*x,y,z]
  return [[at(.083,-.032,.060),at(.122,-.032,.060)],
          [at(.122,-.032,.060),at(.122,.032,.060)],
          [at(.122,.032,.060),at(.083,.032,.060)]]
})

export function potParts(origin,cylinder,surface){
  const loops=potLoops.map(([a,b])=>'<geom type="capsule" size=".006" fromto="'+
    a.concat(b).join(' ')+'" '+surface+'/>').join('')
  // Thin tangential supports form the rim. A solid cylinder would seal
  // the opening, and coincident curved surfaces jitter at rest.
  const rim=Array.from({length:32},(_,i)=>{
    const a=i*Math.PI/16
    return '<geom type="box" size=".003 .00845 .037" pos="'+.086*Math.cos(a)+' '+.086*Math.sin(a)+
      ' .043" quat="'+Math.cos(a/2)+' 0 0 '+Math.sin(a/2)+'" '+surface+'/>'
  }).join('')
  return '<body name="lid" pos="'+origin.join(' ')+'">'+
    '<joint name="spindle" type="slide" axis="0 0 1" range="-.002 .060" damping="1.1" solreflimit=".004 1"/>'+
    '<inertial pos="0 0 -.048" mass=".112" diaginertia=".000337 .000337 .000352"/>'+
    cylinder('handle','.036 .060',-.006)+cylinder('cover','.091 .004',-.070)+'</body>'+
    '<body name="stockpot" pos="'+origin[0]+' '+origin[1]+' '+(origin[2]-.154)+'">'+
    cylinder('pot','.089 .003',.003)+rim+loops+'</body>'
}

export function checkPot(score,c,velocity) {
  // Only forces exerted on the moving lid by the specified fingertips count.
  const load=c.lidLoad.slice(0,3)
  const contact=load.reduce((a,b)=>a+b,0)
  const stable=score.height>=45 && velocity<.012
  const seated=Math.abs(score.height)<9 && velocity<.008 && c.nested
  if(score.phase==='grasp'){
    if(seated && Math.min(...load)>=1.95)score.change('raise',150)
    return
  }
  if(score.phase==='raise'||score.phase==='lower'){
    if(score.phase==='lower'&&seated){
      score.change('unpinch',1000)
    }else if(contact<=.2){
      score.lifted=false
      score.change('grasp',150)
    }else if(score.phase==='raise'){
      score.held=stable?score.held+5:0
      if(score.held>=score.required){
        score.lifted=true
        score.change('lower',1000)
      }
    }
    return
  }
  if(score.phase==='unpinch'){
    // A brief bounce during finger extension resets the dwell timer. Only
    // reopening the guide beyond the closed band invalidates the placement.
    if(Math.abs(score.height)>9){
      score.change(contact>.2?'lower':'grasp',contact>.2?1000:150)
      return
    }
    score.held=seated && contact<.1 && !c.touching?score.held+5:0
    if(score.held>=score.required)score.outcome='success'
  }
}
