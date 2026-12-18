import {steel,steelDark,bright,aqua,ink,gold,disc,box,tau} from './revo-parts.js?v=8'

// Shallow enamel dishes. Segment walls and undersides are collision geometry.
// Food is carried discretely without changing collision masks at pickup.
function dish(fixed,x,pan){
  const r=pan?.105:.081,y=.112,offset=.143,c=pan?ink:aqua
  const z=-.061,h=pan?.021:.042
  fixed.push(box(x,y,z+.004,2*r,2*offset,.008,c))
  for(const sign of [-1,1]){
    fixed.push(box(x+sign*r,y,z+h/2,.005,2*offset,h,c),
      box(x+sign*r,y,z+h,.006,2*offset,.002,pan?steel:bright,false))
    const cy=y+sign*offset
    fixed.push(disc(x,cy,z+.0038,r,.0076,c))
    for(let i=0;i<16;i++){
      const a=(i+.5)*sign*tau/32
      const u=x+r*Math.cos(a),v=cy+r*Math.sin(a)
      fixed.push(box(u,v,z+h/2,.005,.0162,h,c,true,0,a),
        box(u,v,z+h,.006,.0162,.002,pan?steel:bright,false,0,a))
    }
    if(pan)fixed.push(box(x,cy+sign*(r+.014),z+.025,.062,.028,.011,steelDark))
  }
}
export function kitchen(fixed,body){
  dish(fixed,-.027,true)
  dish(fixed,.175,false)
  for(const [i,key] of ['potato','meat1','meat2'].entries()){
    const bits=[],c=i?0xc85f50:gold
    bits.push(disc(0,0,0,.033,.106,c),disc(0,0,.056,.03,.006,i?0xdc7d72:0xf4d37b))
    if(i){
      for(let j=-1;j<=1;j++)bits.push(box(j*.013,0,.0592,.002,j?.043:.054,.0004,0xfce2c6,false,0,.19))
    }else{
      for(let j=0;j<6;j++)bits.push(disc(.013*Math.sin(j*2),.014*Math.cos(j*2),.0592,.0017,.0004,0xa47d33,false))
    }
    body(key,bits,[0,i*.112,0],[.175,i*.112,0],null)
  }
}
