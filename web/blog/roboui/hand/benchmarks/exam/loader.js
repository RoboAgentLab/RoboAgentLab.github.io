// Fetch only the selected scene, its hand and its rig. Content-addressed
// buffers can be reused by the browser across both hands and all 30 tasks.
import {asset} from '../../math.js'

const BASE='benchmarks/exam/'
const decode=b=>new TextDecoder().decode(b)
export async function sha256(bytes) {
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')
}
export async function checked(index,name,read=asset) {
  if(!Object.hasOwn(index.assets,name) || !/^(?:mj\.wasm|[a-z]+-[0-9a-f]{20})\.gz$/.test(name))
    throw Error('Unknown asset')
  const bytes=await read(BASE+name),[digest,n]=index.assets[name]
  if(bytes.byteLength!==n || await sha256(bytes)!==digest)throw Error('Inconsistent scene file '+name)
  return bytes
}
export async function renderAssets(index,entry,read) {
  const parts=await Promise.all(entry.render.map(async name=>JSON.parse(decode(await checked(index,name,read)))))
  return Object.assign(Object.create(null),...parts)
}
export async function physicsAssets(index,entry,read) {
  const [kernel,bindings,scene,...blocks]=await Promise.all(
    [index.kernel,index.binding,entry.reset,...entry.model].map(name=>checked(index,name,read)))
  const {config,checkpoint,scene:visuals,chunks,sha256:hash}=JSON.parse(decode(scene))
  if(config.id!==entry.id || config.revision!==index.source || config.components!==checkpoint.model.data.nu)
    throw Error('Inconsistent scene metadata')
  const modelBytes=new Uint8Array(chunks.reduce((n,[,,len])=>n+len,0))
  let cursor=0
  for(const [part,start,len] of chunks){
    modelBytes.set(blocks[part].subarray(start,start+len),cursor)
    cursor+=len
  }
  if(await sha256(modelBytes)!==hash)throw Error('Inconsistent MuJoCo model')
  return {config,checkpoint,visuals,kernel,modelBytes,bindings:decode(bindings),hash}
}
