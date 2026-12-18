const ink=0x263347, bright=0xf1f4f3, orange=0xff9f34, steel=0xb5c2cd,
      steelDark=0x546478, aqua=0x147f83, blue=0x3066ae, red=0xbd3730, gold=0xe2b14c

// A disc uses radius and full height. A box uses full side lengths.
// Decorations carry no mass and have no contact surface.
const disc=(x,y,z,r,h,color,hit=true,rx=0,rz=0)=>({shape:'cylinder',p:[x,y,z],size:[r,h/2],color,hit,rx,rz})
const box=(x,y,z,w,l,h,color,hit=true,rx=0,rz=0)=>({shape:'box',p:[x,y,z],size:[w/2,l/2,h/2],color,hit,rx,rz})
const tau=2*Math.PI
function handle(color){
  return [disc(0,0,0,.033,.106,color),
    disc(0,0,.053,.031,.001,steel,false),disc(0,0,-.052,.0334,.002,steelDark,false),
    ...Array.from({length:40},(_,i)=>{
      const a=i*tau/40
      return box(.033*Math.cos(a),.033*Math.sin(a),0,.0005,.0011,.09,steelDark,false,0,a)
    })]
}
export {ink,bright,orange,steel,steelDark,aqua,blue,red,gold,disc,box,tau,handle}
