import boot from './mj.js'

// MuJoCo and CPython have separate WASM memories. The simulation only sees
// actuator targets and (for PaperShell) the benchmark's own elastic forces.
export async function newSession(py, wasmBinary, modelBytes, checkpoint, bindings) {
  const u = await boot({wasmBinary})
  const put = (bytes, consume) => {
    const p = u._malloc(bytes.length)
    if (!p) throw Error('Insufficient memory for model')
    try { u.HEAPU8.set(bytes,p); return consume(p) }
    finally { u._free(p) }
  }
  const version=put(modelBytes,p=>u._load_model(p,modelBytes.length))
  if(version!==340)throw Error('Expected MuJoCo 3.4.0')
  const {model, files, flags, objects, state}=checkpoint
  const {data:m}=model
  if (state.length!==u._exam_state_size(flags)||m.nu!==u._len_ctrl()||m.nq!==u._len_qpos())
    throw Error('Mismatched DexHand checkpoint')
  const start=new Uint8Array(new Float64Array(state).buffer)
  const write=(ptr,src,count)=>{
    const view=src.getBuffer('f64')
    try {
      if(view.data.length!==count||view.data.byteLength!==count*8)throw Error('Bad buffer length')
      u.HEAPF64.set(view.data,ptr>>>3)
    }finally{view.release()}
  }
  const read=(ptr,len)=>u.HEAPF64.subarray(ptr>>>3,(ptr>>>3)+len)
  const api={
    advance(mode,ctrl,force){
      if(mode!==0){
        write(u._ptr_ctrl(),ctrl,m.nu)
        write(u._exam_applied(),force,m.nv)
      }
      const ptr=u._exam_data(mode)
      return read(ptr,u.HEAPF64[ptr>>>3])
    },
    state:k=>read(u._exam_state(k),u._exam_state_size(k)),
    size:k=>u._exam_state_size(k),
    quat:(...a)=>read(u._exam_quat(...a),4),
    rotation:(...a)=>read(u._exam_rotation(...a),9),
    closest:()=>read(u._exam_closest(),6),
    distance:(a,b,limit)=>u._exam_distance(a,b,limit)
  }
  py.registerJsModule('oxs_wasm',api)
  const dir='/dexhand'
  py.FS.mkdirTree(dir)
  py.FS.mkdirTree(dir+'/assets/source')
  if(files['assets/source/hario_mechanism.py']){
    // The original mill authoring file verifies its hash before import.
    // Its mesh builder is never invoked with a precompiled scene.
    py.FS.mkdirTree(dir+'/scipy/spatial')
    py.FS.writeFile(dir+'/scipy/spatial/transform.py','Rotation = None\n')
  }
  for (const [name,data] of Object.entries(files)){
    if(!/^(?:assets\/(?:source\/)?)?[a-z_0-9]+\.(py|json)$/.test(name))throw Error('Unexpected source filename')
    py.FS.writeFile(dir+'/'+name,data)
  }
  py.FS.writeFile(dir+'/mujoco.py',bindings)
  py.FS.writeFile(dir+'/init.json',JSON.stringify({model,objects}))
  py.runPython("import sys,os; sys.path.insert(0,'/dexhand'); os.chdir('/dexhand'); import mujoco; mujoco.init('/dexhand')")
  const call=py.runPython('mujoco.execute')
  const status=py.runPython('mujoco.report')
  const reset=py.runPython('mujoco.reset')
  const engine={
    reset(){
      put(start,p=>u._exam_init(flags,p))
      this.n=0; this.result=JSON.parse(reset()); this.time0=u._clock_value()
      return this.result
    },
    run(block){
      if(this.result.done||this.result.failed||this.result.success)throw Error('Episode ended')
      const rows=block.length/m.nu
      if(!(block instanceof Float64Array)||!Number.isInteger(rows)||rows<1||rows>256||!block.every(Number.isFinite))
        throw Error('Invalid motor target block')
      const used=call(block,rows)
      this.n+=used
      this.result=JSON.parse(status())
      return used
    },
    read(name){
      if(name==='flex')return read(u._flex_vertices(),m.nflexvert*3).slice()
      return read(u['_ptr_'+name](),u['_len_'+name]()).slice()
    },
    pose(id,targets){
      if(targets.length!==m.nu || !targets.every(Number.isFinite))throw Error('Invalid posture')
      return put(new Uint8Array(Float64Array.from(targets).buffer), p=>{
        const addr=u._exam_pose(id,p)
        if(!addr)throw Error('Unsupported wrist kinematics')
        return read(addr,12+6*m.nu).slice()
      })
    },
    get time(){return u._clock_value()-this.time0},
    contacts(){
      const rows=[],n=u._ncon()
      for(let i=0;i<n;i++)rows.push(read(u._contact_info(i),7).slice())
      return rows
    },
    close(){
      call.destroy();status.destroy();reset.destroy()
      py.unregisterJsModule('oxs_wasm')
      u._exam_release_preview()
      u._cleanup()
    },
  }
  engine.reset()
  return engine
}
