// Visuals follow MuJoCo's geom frames, not a separate animation. Keep the
// original meshes, materials and textures. Goal outlines never collide and
// are excluded from depth so a click always picks an actual surface.
function drawWorld(T,sim){
  const {m,d,cfg}=sim;
  const family=cfg.family, isFetch=family==='fetch', isMW=family==='mw';
  const nativeCamera=['lib','geomotion','suite','zoo','compo','contact4'].includes(family),desk=family==='desk',og=family==='og',table=nativeCamera||family==='fruit'?cfg.table:desk?.75:isFetch?.4:0, slide=cfg.id.endsWith('-slide');
  const center=og?[.402,0,.114]:desk?[0,.666,.866]:isFetch?[slide?1.24:1.365,.79,.508]:isMW?[0,.677,.102]:[slide?.792:.63,-.012,.123];
  // Look into cabinets, housings and receptacles from the open side.
  const frontal=/^mw-(shelf|door|drawer|coffee|button|window|handle|peg-insert|pick-place-wall|push-wall|reach-wall|stick|soccer)/.test(cfg.id);
  const home=og?{yaw:0,pitch:cfg.kind==='scene'?-48:-57,distance:cfg.kind==='scene'?1.02:.94}:desk?{yaw:-115,pitch:-51,distance:1.46}:{yaw:isMW?(frontal?-42:12):slide?-52:15,pitch:isMW?-47:-40,
    distance:isFetch?(slide?1.27:.93):isMW?1.04:.91};
  if(nativeCamera){
    const k=cfg.camera,R=d.cam_xmat,loc=read3(d.cam_xpos,k);
    const z=[2,5,8].map(i=>R[k*9+i]);
    home.pitch=-Math.asin(z[2])*180/Math.PI;
    home.yaw=Math.atan2(z[1],z[0])*180/Math.PI;
    home.distance=(loc[2]-table-.09)/Math.max(.2,z[2]);
    for(let i=0;i<3;i++)center[i]=loc[i]-home.distance*z[i];
  }
  if(family==='aloha'){
    center.splice(0,3,0,.035,.14);
    Object.assign(home,{yaw:-90,pitch:-36,distance:1.07});
  }
  if(family==='fruit'){
    const multi=cfg.kind==='multi';
    center.splice(0,3,.298,multi?-.138:0,multi?.657:.785);
    Object.assign(home,{yaw:multi?-64:-112,pitch:-20,distance:multi?.52:.566});
  }
  if(family==='contact4'&&cfg.kind!=='pivot'){
    center.splice(0,3,cfg.kind==='wipe'?.065:0,0,table+.052);
    Object.assign(home,{yaw:20,pitch:-43,distance:.832});
  }
  if(family==='robopal'){
    const drawer=['drawer','box','cabinet'].includes(cfg.kind);
    center.splice(0,3,drawer?.485:.413,0,cfg.kind==='pick'?.635:cfg.kind==='cabinet'?.56:.525);
    Object.assign(home,{yaw:drawer?-122:cfg.kind==='pick'?-35:16,
      pitch:drawer?-50:cfg.kind==='pick'?-33:-40,distance:cfg.kind==='pick'?1.05:drawer?.82:.74});
  }
  if(family==='lowcost'){
    center.splice(0,3,.03,.115,.108);
    Object.assign(home,{yaw:9,pitch:-41,distance:.54});
  }
  if(family==='nexus'){
    center.splice(0,3,.202,.069,.084);
    Object.assign(home,{yaw:-57,pitch:-37,distance:.674});
  }
  if(family==='hil'){
    const multi=cfg.id==='hil-arrange';
    center.splice(0,3,...(multi?[.4,0,.083]:[.48,0,.06]));
    Object.assign(home,{yaw:multi?0:29,pitch:multi?-60:-32,distance:multi?1.2:.56});
  }
  if(family==='compo'){
    // Look into the bins from above their front edges. A straight front
    // view hides the object behind the rim and the interior of the shelf.
    center.splice(0,3,.067,-.028,.93);
    Object.assign(home,{yaw:cfg.rule.kind==='Shelf'?-28:-9,pitch:-51,distance:1.063});
  }
  if(family==='zoo'){
    center[0]=-.042;center[1]=cfg.rule.kind==='drawer'?.05:-.032;center[2]=.988;
    Object.assign(home,{yaw:14,pitch:-50,distance:.963});
  }
  if(family==='suite'){
    // Frame the gripper and both bins on a landscape display. Keep the
    // original eye-in-hand camera and calibrate clicks on the displayed view.
    const bin=cfg.rule.kind==='bin',door=cfg.rule.kind==='door';
    [center[0],center[1],center[2]]=bin?[-.01,-.025,.989]:door?[-.18,-.19,1.08]:cfg.rule.kind==='peg'?[.01,0,.954]:[-.048,0,.967];
    Object.assign(home,bin?{yaw:0,pitch:-42,distance:1.19}:door?{yaw:23,pitch:-30,distance:1.09}:{yaw:13,pitch:-32,distance:.84});
  }
  const scene = new T.Scene();
  scene.background=new T.Color(0xd6dfea);
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',alpha:false});
  renderer.setSize(720,480,false);
  renderer.outputEncoding=T.sRGBEncoding;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  const ambient=new T.HemisphereLight(0xfffaf2,0xd6e2f4,.94);
  ambient.position.set(0,0,1);scene.add(ambient);
  const sun=new T.DirectionalLight(0xfff4e2,1.24);
  sun.position.set(center[0]+1.2,center[1]-1.1,2.6);
  sun.target.position.set(...center);
  sun.castShadow=true;sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{left:-1.15,right:1.15,top:1.15,bottom:-1.15,near:.2,far:5});
  sun.shadow.normalBias=.00055;sun.shadow.bias=-.00008;sun.shadow.radius=2;
  scene.add(sun,sun.target);
  const fill=new T.DirectionalLight(0xd5ebff,.52);
  fill.position.set(-1,1,1);scene.add(fill);
  const geometries=new Map(), materials=new Map(), textures=new Map(), parts=[];
  function triangleMesh(k){
    if(geometries.has(k))return geometries.get(k);
    const a=m.mesh_vertadr[k], b=m.mesh_normaladr[k], i=m.mesh_faceadr[k]*3;
    const count=m.mesh_facenum[k]*3, vertices=m.mesh_vert, faces=m.mesh_face;
    const N=m.mesh_normal, nf=m.mesh_facenormal;
    const pos=new Float32Array(count*3), normal=new Float32Array(count*3);
    const uv=new Float32Array(count*2), tex=m.mesh_texcoord, tf=m.mesh_facetexcoord, t=m.mesh_texcoordadr[k];
    for(let j=0;j<count;j++){
      const v=(a+faces[i+j])*3,n=(b+nf[i+j])*3;
      for(let l=0;l<3;l++){
        pos[3*j+l]=vertices[v+l];normal[3*j+l]=N[n+l];
      }
      if(t>=0&&tf[i+j]>=0){
        const p=(t+tf[i+j])*2;uv[2*j]=tex[p];uv[2*j+1]=tex[p+1];
      }else{
        uv[2*j]=.5+vertices[v]*2;uv[2*j+1]=.5+vertices[v+1]*2;
      }
    }
    const mesh=new T.BufferGeometry();
    mesh.setAttribute('position',new T.BufferAttribute(pos,3));
    if(b>=0)mesh.setAttribute('normal',new T.BufferAttribute(normal,3));else mesh.computeVertexNormals();
    mesh.setAttribute('uv',new T.BufferAttribute(uv,2));
    geometries.set(k,mesh);
    return mesh;
  }
  function geometry(i,type){
    const [a,b,c]=read3(m.geom_size,i);
    switch(type){
      case 0:return new T.PlaneGeometry(10,10);
      case 2:return new T.SphereGeometry(a,28,18);
      case 3:return new T.CapsuleGeometry(a,2*b,8,24).rotateX(Math.PI/2);
      case 4:return new T.SphereGeometry(1,24,16).scale(a,b,c);
      case 5:return new T.CylinderGeometry(a,a,2*b,40).rotateX(Math.PI/2);
      case 6:return new T.BoxGeometry(2*a,2*b,2*c);
      case 7:return triangleMesh(m.geom_dataid[i]);
      default:throw Error('Unsupported MuJoCo shape '+type);
    }
  }
  function texture(id,material,type){
    if(id<0)return null;
    const key=material+'/'+type;
    if(textures.has(key))return textures.get(key);
    const w=m.tex_width[id],h=Math.min(m.tex_height[id],w*2),channels=m.tex_nchannel[id];
    // MuJoCo 3.9 exposes texture offsets as 64-bit integers.
    const data=m.tex_data, start=Number(m.tex_adr[id]), rgba=new Uint8Array(4*w*h);
    for(let i=0;i<w*h;i++){
      const j=start+channels*i;
      rgba[4*i]=data[j];rgba[4*i+1]=data[j+1];rgba[4*i+2]=data[j+2];rgba[4*i+3]=255;
    }
    const tex=new T.DataTexture(rgba,w,h,T.RGBAFormat);
    tex.encoding=T.sRGBEncoding;tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.generateMipmaps=true;tex.minFilter=T.LinearMipMapLinearFilter;tex.magFilter=T.LinearFilter;
    const repeat=type===0?3:1;
    tex.repeat.set(m.mat_texrepeat[2*material]*repeat,m.mat_texrepeat[2*material+1]*repeat);
    tex.needsUpdate=true;textures.set(key,tex);
    return tex;
  }
  for(let i=0;i<m.ngeom;i++){
    // Native default group visibility. Avoid duplicate collision approximations.
    if((nativeCamera?m.geom_group[i]!==1:m.geom_group[i]>2)||m.body_mocapid[m.geom_bodyid[i]]>=0)continue;
    const mat=m.geom_matid[i],type=m.geom_type[i];
    const explicit=Array.from(m.geom_rgba.subarray(i*4,i*4+4));
    const useMaterial=mat>=0&&explicit.every((c,j)=>c===(j===3?1:.5));
    const rgba=useMaterial?Array.from(m.mat_rgba.subarray(mat*4,mat*4+4)):explicit;
    if(rgba[3]<.01)continue;
    const key=og?i:[mat,type,...rgba].join('/');
    if(!materials.has(key)){
      const numRoles=m.nmat?m.mat_texid.length/m.nmat:0;
      const map=mat>=0?texture(m.mat_texid[numRoles*mat+1],mat,type):null;
      const color=new T.Color().setRGB(...rgba.slice(0,3)).convertSRGBToLinear();
      // Preserve contrast on Fetch's nearly white table and fingers.
      if(family==='fruit'){
        // Recreate the neutral ground when the original 2K tile is absent.
        if(type===0)color.set(0x526961);
        else if(Math.min(color.r,color.g,color.b)>.56)color.multiplyScalar(.48);
      }else if(family==='robopal')color.multiplyScalar(type===0?.28:.58);
      else if(nativeCamera)color.multiplyScalar(.55);
      else if(desk)color.setRGB(...rgba.slice(0,3).map(x=>.65*Math.min(x,1))).convertSRGBToLinear();
      else if(isFetch&&type===6&&m.geom_size[i*3]>.15)color.multiplyScalar(.48);
      else if(isFetch)color.multiplyScalar(.78);
      if(map&&!useMaterial&&type!==0)color.lerp(new T.Color(0xffffff),.1);
      const metallic=mat<0?.04:Math.max(.02,Math.min(.36,m.mat_specular[mat]*.44));
      const shade=new T.MeshStandardMaterial({color,map,metalness:metallic,roughness:map?.78:.52,
        transparent:rgba[3]<1,opacity:rgba[3],side:T.DoubleSide});
      materials.set(key,shade);
    }
    const part=new T.Mesh(geometry(i,type),materials.get(key));
    part.castShadow=type!==0;part.receiveShadow=true;part.matrixAutoUpdate=false;
    if(family==='lowcost'&&cfg.target&&i===sim.index(5,'target_region')){
      part.layers.set(1);
      part.castShadow=false;
    }
    parts.push([i,part]);scene.add(part);
  }
  const goal=new T.Group();
  function highlight(geometry,opacity){
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0xf71d22,transparent:true,opacity,depthWrite:false}));
    mesh.layers.set(1);goal.add(mesh);return mesh;
  }
  const [x,y,z]=cfg.target||[];
  const radius=isMW?.017:.022;
  // Some tests express the goal as a joint angle or an internal landmark.
  // Their physical object (not an unrelated floating target) indicates the goal.
  if(cfg.target&&family!=='lowcost'&&!/^(mw-(hammer|lever-pull|dial-turn|assembly|disassemble|faucet-|door-|handle-|button-|window-|coffee-button|drawer-|peg-|stick-|basketball))/.test(cfg.id)){
    if(z-table>radius*2.2){
      highlight(new T.SphereGeometry(radius,24,16),.75).position.set(x,y,z);
      const halo=highlight(new T.TorusGeometry(radius,.00145,10,48),.93);
      halo.position.set(x,y,z);halo.rotation.x=Math.PI/2;
    }
    highlight(new T.RingGeometry(.029,.035,54),.92).position.set(x,y,table+.0012);
    if(z-table>radius*2.2)highlight(new T.CylinderGeometry(.0009,.0009,z-table,10).rotateX(Math.PI/2),.55).position.set(x,y,(z+table)/2);
    scene.add(goal);
  }
  // Goal marks are visible in RGB. They must never cover a point
  // selected in the depth view or become graspable geometry.
  const lit=new Set();
  if(og){
    const rgb=v=>new T.Color().setRGB(...v.slice(0,3)).convertSRGBToLinear();
    for(const c of cfg.cubes){
      c.geoms.forEach(id=>lit.add(id));
      const box=new T.BoxGeometry(.041,.041,.041),color=rgb(c.color);
      const fill=new T.Mesh(box,new T.MeshBasicMaterial({color,transparent:true,opacity:.22,depthWrite:false}));
      const lines=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color}));
      for(const obj of [fill,lines]){
        obj.position.set(...c.goal);
        obj.layers.set(1);goal.add(obj);
      }
    }
    cfg.buttonGeoms.forEach((id,i)=>{
      lit.add(id);
      const [x,y,z]=Array.from(d.geom_xpos.subarray(3*id,3*id+3));
      const ringColor=rgb(cfg.colors[cfg.targetButtons[i]]);
      for(const [inner,outer,color,dz] of [[.029,.041,0x192636,.002],[.031,.039,ringColor,.0025]]){
        const mark=new T.Mesh(new T.RingGeometry(inner,outer,48),new T.MeshBasicMaterial({color,side:T.DoubleSide}));
        mark.position.set(x,y,z+dz);mark.layers.set(1);goal.add(mark);
      }
    });
    scene.add(goal);
  }
  // Task Zoo draws its serving plate as an MJCF site with no collision
  // geometry. Keep it visible in RGB and out of the depth/point selection.
  if(family==='zoo'&&cfg.rule.kind==='kitchen'){
    const id=sim.index(6,'ServingRegionRed_plate');
    const box=new T.BoxGeometry(...read3(m.site_size,id).map(v=>v*2));
    const plate=highlight(box,.92);
    plate.position.set(...read3(d.site_xpos,id));
    const mat=new T.Matrix4().setFromMatrix3(new T.Matrix3().fromArray(d.site_xmat,9*id).transpose());
    plate.setRotationFromMatrix(mat);
    scene.add(goal);
  }
  // The plate destination is an MJCF site. Unlike the gate and mango
  // tasks there's no pad geom. Use its box in RGB only, including insets.
  if(family==='geomotion'&&cfg.process==='plate_detour'){
    const id=sim.index(6,cfg.rules[0].destination);
    if(id<0)throw new Error('Missing GeoMotion plate region');
    const rgba=m.site_rgba.subarray(4*id,4*id+4);
    const color=new T.Color().setRGB(...rgba.subarray(0,3)).convertSRGBToLinear();
    const box=new T.BoxGeometry(...read3(m.site_size,id).map(s=>2*s));
    const fill=new T.Mesh(box,new T.MeshBasicMaterial({color,transparent:true,opacity:rgba[3],depthWrite:false}));
    const line=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color,depthWrite:false}));
    const rotation=new T.Matrix4().setFromMatrix3(new T.Matrix3().fromArray(d.site_xmat,id*9).transpose());
    for(const mark of [fill,line]){
      mark.position.set(...read3(d.site_xpos,id));
      mark.setRotationFromMatrix(rotation);
      mark.layers.set(1);goal.add(mark);
    }
    scene.add(goal);
  }
  // Show the task's native target sites without affecting depth or picking.
  const targets=[];
  if(family==='robopal'){
    for(const [,,dst,radius] of cfg.goals){
      const slot=sim.index(6,dst);
      const color=new T.Color().setRGB(...m.site_rgba.subarray(4*slot,4*slot+3));
      const geom=new T.SphereGeometry(m.site_size[3*slot],20,14);
      const shell=new T.Mesh(geom,new T.MeshBasicMaterial({color,opacity:.57,transparent:true,depthWrite:false}));
      const ring=new T.Mesh(new T.TorusGeometry(radius,.0016,8,36),new T.MeshBasicMaterial({color}));
      for(const obj of [shell,ring]){
        obj.layers.set(1);scene.add(obj);targets.push([obj,slot]);
      }
    }
  }
  let burner;
  if(nativeCamera&&cfg.burner){
    const [id]=cfg.burner;
    const a=Array.from(m.site_size.subarray(3*id,3*id+3));
    const ring=new T.CylinderGeometry(a[0],a[0],2*a[1],48);
    ring.rotateX(Math.PI/2);
    burner=new T.Mesh(ring,new T.MeshBasicMaterial({color:0xff5233,transparent:true,opacity:.8}));
    burner.layers.set(1);scene.add(burner);
  }
  // Render the actual deformed surface in both RGB and depth. MuJoCo's
  // contact spheres stay hidden in group 4. Do not sample a rigid proxy.
  let syncCloth;
  if(family==='aloha'&&cfg.judge.kind==='fold'){
    const {vertices,triangles,color}=cfg.judge;
    if(m.nflex!==1||d.flexvert_xpos.length!==vertices.length*3)throw Error('Missing towel mesh.');
    const sheet=new T.BufferGeometry();
    const position=new T.BufferAttribute(new Float32Array(vertices.length*3),3);
    sheet.setAttribute('position',position);
    sheet.setIndex(triangles);
    const shade=new T.MeshStandardMaterial({
      color:new T.Color().setRGB(...color).convertSRGBToLinear(),
      side:T.DoubleSide,roughness:.94
    });
    const cloth=new T.Mesh(sheet,shade);
    cloth.castShadow=true;
    cloth.receiveShadow=true;
    scene.add(cloth);
    syncCloth=()=>{
      position.array.set(d.flexvert_xpos);
      position.needsUpdate=true;
      sheet.computeVertexNormals();
      sheet.computeBoundingSphere();
    };
  }
  // The 19 edge positions come directly from the current flex state,
  // shared by the RGB, depth and point-cloud cameras.
  let syncCable;
  if(family==='aloha'&&cfg.judge.kind==='wrap'){
    const {edges,radius,color}=cfg.judge;
    if(m.nflex!==1||m.nflexedge!==edges.length||d.flexvert_xpos.length!==3*(edges.length+1)){
      throw Error('Missing headphone cable.');
    }
    const material=new T.MeshStandardMaterial({
      color:new T.Color().setRGB(...color).convertSRGBToLinear(),roughness:.62
    });
    const rod=new T.CylinderGeometry(radius,radius,1,12),cap=new T.SphereGeometry(radius,12,8);
    function piece(shape){
      const mesh=new T.Mesh(shape,material);
      mesh.castShadow=true;
      mesh.receiveShadow=true;
      scene.add(mesh);
      return mesh;
    }
    const nodes=Array.from({length:edges.length+1},()=>piece(cap));
    const links=edges.map(()=>piece(rod)),up=new T.Vector3(0,1,0),v=new T.Vector3();
    syncCable=()=>{
      nodes.forEach(({position},k)=>position.fromArray(d.flexvert_xpos,k*3));
      edges.forEach(([i,j],k)=>{
        const link=links[k],a=nodes[i].position,b=nodes[j].position;
        v.subVectors(b,a);
        const length=v.length();
        link.visible=length>1e-9;
        if(!link.visible)return;
        link.position.lerpVectors(a,b,.5);
        link.quaternion.setFromUnitVectors(up,v.divideScalar(length));
        link.scale.y=length;
      });
    };
  }
  function sync(){
    if(syncCable)syncCable();
    if(syncCloth)syncCloth();
    for(const [obj,id] of targets)obj.position.set(...read3(d.site_xpos,id));
    if(burner){
      const [id,address]=cfg.burner;
      burner.visible=family==='zoo'?sim.stoveOn:d.qpos[address]>=.5;
      burner.position.set(...read3(d.site_xpos,id));
    }
    const p=d.geom_xpos,r=d.geom_xmat;
    for(const [i,part] of parts){
      if(family==='fruit')part.visible=m.geom_group[i]<=2;
      if(family==='contact4'&&cfg.kind==='wipe')part.visible=!sim.wiped.has(i);
      if(og&&(lit.has(i)||cfg.handles?.includes(m.geom_matid[i]))){
        const src=lit.has(i)?m.geom_rgba:m.mat_rgba,j=4*(lit.has(i)?i:m.geom_matid[i]);
        part.material.color.setRGB(src[j],src[j+1],src[j+2]).convertSRGBToLinear();
      }
      const j=i*9,k=i*3;
      part.matrix.set(r[j],r[j+1],r[j+2],p[k],r[j+3],r[j+4],r[j+5],p[k+1],
        r[j+6],r[j+7],r[j+8],p[k+2],0,0,0,1);
      part.matrixWorldNeedsUpdate=true;
    }
    renderer.shadowMap.needsUpdate=true;
  }
  return {renderer,scene,home,center,table,sync};
}
