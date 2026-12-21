// Frame transport, calibrated camera feeds and shared high-level commands.
const webLink = new MessageChannel(), send = data => webLink.port1.postMessage(data);

let serial = Promise.resolve(), latestDepth = {}, lastMessage = '', latestPath = [];

const directions = {MV_FWD:[1,0,0], MV_BACK:[-1,0,0], MV_LEFT:[0,1,0],
  MV_RIGHT:[0,-1,0], MV_UP:[0,0,1], MV_DOWN:[0,0,-1]};

const clipped = (n,lo,hi) => {
  if(typeof n !== 'number'||!Number.isFinite(n)) throw Error('Expected a finite control value.');
  return clamp(n,lo,hi);
};
const tuple = (xs,max) => {
  if(!Array.isArray(xs)||xs.length!==3) throw Error('Expected three coordinates.');
  return xs.map(x=>clipped(x,-max,max));
};
const slice3 = (s,i)=>Array.from(s.subarray(i*3,i*3+3));

const b64 = array => {
  const bytes = new Uint8Array(array.buffer,array.byteOffset,array.byteLength);
  let result='';
  for(let i=0;i<bytes.length;i+=16384) result+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(result);
};

// Use the same geometry for RGB and metric depth. Perspective rays are shared by
// pixel tools and the point-cloud UIs. All sensor values belong to one revision.
const captures=new Map();
let depthMaterial;
function captureTarget(w,h){
  const key=w+'x'+h;
  if(!captures.has(key)){
    const out=document.createElement('canvas');out.width=w;out.height=h;
    const ctx=out.getContext('2d'), image=ctx.createImageData(w,h);
    const rgb=new T.WebGLRenderTarget(w,h,{encoding:T.sRGBEncoding});
    const depth=new T.WebGLRenderTarget(w,h);
    const bytes=new Uint8Array(w*h*4);
    captures.set(key,{out,ctx,image,rgb,depth,bytes});
  }
  return captures.get(key);
}

function capture(name,withDepth=false,cloud=false){
  const {w,h,cam:c,camera}=cameraFor(name);
  const {out,ctx,image,rgb,depth,bytes}=captureTarget(w,h);
  const previous=renderer.getRenderTarget(),background=scene.background,override=scene.overrideMaterial;
  const read=target=>{
    renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,c);
    renderer.readRenderTargetPixels(target,0,0,w,h,bytes);
  };
  try{
    c.layers.enable(1);read(rgb);c.layers.disable(1);
    for(let y=0;y<h;y++)image.data.set(bytes.subarray((h-y-1)*w*4,(h-y)*w*4),y*w*4);
    ctx.putImageData(image,0,0);
    const frame={width:w,height:h,camera,rgb:out.toDataURL('image/jpeg',.9)};
    if(withDepth){
      depthMaterial ||= new T.ShaderMaterial({
        vertexShader:'varying float z; void main(){vec4 v=modelViewMatrix*vec4(position,1.); z=-v.z; gl_Position=projectionMatrix*v;}',
        fragmentShader:'varying float z; void main(){float n=floor(z*10000.+.5); gl_FragColor=vec4(mod(n,256.),floor(n/256.),0.,255.)/255.;}',
        toneMapped:false,side:T.DoubleSide
      });
      scene.overrideMaterial=depthMaterial;scene.background=new T.Color(0);
      read(depth);
      const full=new Float32Array(w*h);
      const sparse=cloud?new Uint16Array(Math.ceil(w/3)*Math.ceil(h/3)):null;
      let n=0;
      for(let y=0;y<h;y++){
        let b=(h-1-y)*w*4;
        for(let x=0;x<w;x++,b+=4){
          const z=(bytes[b]+bytes[b+1]*256)/10000;
          full[y*w+x]=z;
          if(cloud&&y%3===0&&x%3===0)sparse[n++]=Math.round(z*1000);
        }
      }
      latestDepth[name]={camera,full};
      if(sparse)frame.depth=b64(sparse);
    }
    return frame;
  } finally {
    scene.overrideMaterial=override;scene.background=background;renderer.setRenderTarget(previous);
  }
}
function touchReadings(aloha=false){
  const pads=fingerIds.map(()=>({force:0,contacts:[]}));
  const all=d.contact, forces=d.efc_force, bodies=m.geom_bodyid;
  try{
    for(let j=0;j<d.ncon;j++){
      const hit=all.get(j);
      try{
        const row=hit.efc_address;
        if(row<0||forces[row]<=1e-6)continue;
        // The two ALOHA fingertips touch one another at rest. An empty
        // closed gripper must not register a grasp or object pressure.
        const pair=[bodies[hit.geom1],bodies[hit.geom2]];
        if(aloha&&pair.every(body=>fingerIds.includes(body)))continue;
        for(const body of pair){
          // Some Panda models attach the contact pads to fixed child bodies.
          let i=fingerIds.indexOf(body);
          if(i<0&&m.body_jntnum[body]===0)i=fingerIds.indexOf(m.body_parentid[body]);
          if(i<0)continue;
          const padBody=fingerIds[i],p=hit.pos,origin=slice3(d.xpos,padBody),R=d.xmat;
          const local=k=>origin.reduce((a,n,l)=>a+(p[l]-n)*R[padBody*9+l*3+k],0);
          const u=clamp(.5+(local(0)-(aloha?.015:0))/.024,0,1);
          const v=aloha?clamp((.092-Math.abs(local(1)))/.059,0,1):clamp(1-(local(2)-.032)/.026,0,1);
          pads[i].force+=forces[row];pads[i].contacts.push({u,v,force:forces[row]});
        }
      } finally {hit.delete()}
    }
  } finally {all.delete()}
  return pads;
}

function units(action){
  const amount=clipped(action.mm??20,1,100), turn=clipped(action.degrees??10,1,28);
  const sequences=sides.map(s=>{
    const value=sides.length===1?action.unit:action[s]??(s===action.arm?action.unit:null);
    return value==null?[]:Array.isArray(value)?value:[value];
  });
  const length=Math.max(...sequences.map(xs=>xs.length));
  if(length<1||length>64)throw Error('Queue 1–64 actions.');
  return Array.from({length},(_,n)=>sequences.flatMap((xs,i)=>{
    const u=xs[n]??'STILL';
    if(u==='STILL')return [];
    if(!vocabulary.includes(u))throw Error('Unsupported motion: '+u);
    if(Object.hasOwn(directions,u)){
      let [x,y,z]=directions[u];
      if(sides.length===1||(typeof sim!=='undefined'&&sim.cfg.family==='aloha')){
        const yaw=overview.yaw*deg2rad;
        // Screen-aligned planar movement for the GUMI and UIverse keys.
        [x,y]=[-x*Math.cos(yaw)+y*Math.sin(yaw),-x*Math.sin(yaw)-y*Math.cos(yaw)];
      }
      return [{i,mm:[x,y,z].map(v=>amount*v)}];
    }
    if(u.startsWith('ROTATE'))return [{i,deg:[0,0,u==='ROTATE_CW'?turn:-turn]}];
    return [{i,opening:Number(u==='RELEASE')}];
  })).filter(row=>row.length);
}
function skill(i,a){
  const amount=clipped(a.mm??60,1,180)/1000;
  const [x,y,z]=position(i);
  const at=(xyz,opening)=>({i,xyz,opening});
  if(a.name==='open'||a.name==='close')return [{i,opening:Number(a.name==='open')}];
  if(a.name==='lift'||a.name==='descend')return [at([x,y,z+(a.name==='lift'?amount:-amount)])];
  const objects=objectPositions();
  if(!Object.hasOwn(objects,a.object))throw Error('Choose a visible object first.');
  const [u,v,w]=objects[a.object];
  // Fruit Gym's tool approaches along +X. The operator supplies the
  // object and standoff. Do not lift or teleport a berry on contact.
  if(sides.length===1&&sim.cfg.family==='fruit'){
    const clear=[u-amount,v,w];
    if(a.name==='approach')return [at(clear)];
    if(a.name==='align')return [at([x,v,w])];
    if(a.name==='pick')return [{i,opening:1},at(clear),at([u,v,w]),at([u,v,w],0)];
  }
  const over=[u,v,w+Math.max(.08,amount)];
  switch(a.name){
    case 'press': {
      if(!/^button_[0-9]+$/.test(a.object))throw Error('Choose a button.');
      const above=[u,v,w+.086];
      return [at([x,y,Math.max(z,above[2])],0),at(above,0),at([u,v,w-.032],0),at(above,0)];
    }
    case 'approach': return [at([u,v,w+amount])];
    case 'align': return [at([u,v,z])];
    case 'lower': return [at([u,v,w])];
    case 'pick': return [{i,opening:1},at(over,1),at([u,v,w+.035],1),
      at([u,v,w],1),at([u,v,w],0),at([u,v,w+amount/2],0),at([u,v,w+amount],0)];
    default: throw Error('Unsupported skill.');
  }
}
function pixel(action){
  const {camera:c,full}=latestDepth.head;
  const [x,y]=action.uv;
  const u=Math.floor(clipped(x,0,.99999)*c.width), v=Math.floor(clipped(y,0,.99999)*c.height);
  const z=full[v*c.width+u];
  if(!(z>0&&z<overview.distance*2.6))throw Error('Choose a point on the table.');
  const p=c.origin.map((n,j)=>n+z*(c.forward[j]+((u-c.width/2)*c.right[j]+(c.height/2-v)*c.up[j])/c.focal));
  p[2]+=clipped(action.lift??60,-40,350)/1000;
  return p;
}
async function dispatch(a){
  latestPath=[];lastMessage='';
  const i=sides.indexOf(a.arm || activeSide);
  if(i<0)throw Error('Select an available arm.');
  if(a.type==='view'){
    overview={yaw:clipped(a.yaw,-360,360),pitch:clipped(a.pitch,-89,-6),distance:clipped(a.distance,.24,2.6)};
  } else if(a.type==='timed'){
    await runTimed(a,i);
  } else if(a.type==='gumi'){
    for(const commands of units(a))await moveTogether(commands);
  } else if(a.type==='paired'&&sides.length===2){
    await moveTogether(sides.map((side,i)=>({i,xyz:a[side].xyz,opening:a[side].opening})));
  } else if(a.type==='joints'&&sides.length===1&&sim.cfg.family==='nexus'){
    const q=a.radians;
    if(!Array.isArray(q)||q.length!==5)throw Error('Expected five SO-101 arm joints.');
    const joints=q.map((v,j)=>clipped(v,sim.cfg.low[j],sim.cfg.high[j]));
    await moveTogether([{i,joints,opening:a.opening}]);
  } else if(a.type==='skill'){
    for(const cmd of skill(i,a))await moveTogether([cmd]);
  } else if(['grip','jog','waypoint','pixel'].includes(a.type)){
    const xyz=a.type==='pixel'?pixel(a):a.xyz;
    await moveTogether([{i,xyz,mm:a.mm,opening:a.opening,deg:a.deg}]);
  } else if(a.type==='end'){
    send({kind:'review'});
  } else throw Error('Unsupported input for this controller.');
  version++;
}
