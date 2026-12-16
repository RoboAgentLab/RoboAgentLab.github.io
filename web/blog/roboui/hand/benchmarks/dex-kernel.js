import init from './dex340.js'

// A worker owns one model and its data. No simulation state is shared between tabs.
export async function kernel(wasmBinary,bytes) {
  const api=await init({wasmBinary})
  const address=api._malloc(bytes.length)
  let version
  try {
    api.HEAPU8.set(bytes,address)
    version=api._load_model(address,bytes.length)
    if(version!==340)throw Error('DexJoCo model or engine version mismatch')
  } finally {api._free(address)}
  const model={delete:()=>api._cleanup()}
  const views=['qpos','qvel','qacc_warmstart','ctrl','act','mocap_pos','mocap_quat','eq_active',
    'xpos','xmat','site_xpos','site_xmat','geom_xpos','geom_xmat','sensordata']
  class MjData {
    constructor() {
      for(const key of views) {
        const ptr=api['_ptr_'+key](), len=api['_len_'+key]()
        const Type=key==='eq_active'?Uint8Array:Float64Array
        let view
        Object.defineProperty(this,key,{get(){
          const buf=api.HEAPU8.buffer
          if(!view||view.buffer!==buf)view=new Type(buf,ptr,len)
          return view
        }})
      }
    }
    get time(){return api._clock_value()}
    set time(t){api._set_clock(t)}
    get contacts() {
      const n=api._ncon(), list=[]
      for(let i=0;i<n;i++) {
        const ptr=api._contact_info(i)>>>3
        list.push(api.HEAPF64.slice(ptr,ptr+7))
      }
      return list
    }
    delete(){}
  }
  const mj={
    MjData,mj_versionString:()=>'3.4.0',mj_resetData:()=>api._reset_data(),
    mj_forward:()=>api._fwd(),
    step(hands) {
      api._mass_matrix()
      for(const h of hands) {
        if(!api._opspace(h.offset,h.actuator,h.site,h.mocap))throw Error('Arm control failed')
      }
      api._advance()
    }
  }
  return {mj,model}
}
