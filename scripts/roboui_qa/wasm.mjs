import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {unpackBytes} from '../../playground/mujoco/physics.mjs';

const read = path=>readFileSync(new URL('../../playground/'+path,import.meta.url));
const pinned = unpackBytes(gunzipSync(read('vendor/panda/payload.gz')));
async function load(version='3.3.8'){
  const dir=mkdtempSync(join(tmpdir(),'roboui-check-'));
  try{
    const path=join(dir,'mujoco.mjs');
    if(['3.7.0','3.9.0','3.17.0','4.1.0'].includes(version)){
      writeFileSync(path,gunzipSync(read('vendor/mujoco-'+version+'/mujoco.js.gz')));
      writeFileSync(join(dir,'mujoco.wasm'),gunzipSync(read('vendor/mujoco-'+version+'/mujoco.wasm.gz')));
    }else writeFileSync(path,pinned.get('engine'));
    const {default:init}=await import(pathToFileURL(path));
    return await init();
  }finally{rmSync(dir,{recursive:true,force:true})}
}
const mj=await load(),cache=new Map();
function pack(key){
  if(!cache.has(key))cache.set(key,unpackBytes(gunzipSync(read('mujoco/packs/'+key+'.pack'))));
  return cache.get(key);
}
const manifest=JSON.parse(read('mujoco/packs/index.json'));
export {mj, pack, manifest, load};
