import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {unpackBytes} from '../../playground/mujoco/physics.mjs';

const read = path=>readFileSync(new URL('../../playground/'+path,import.meta.url));
const pinned = unpackBytes(gunzipSync(read('vendor/panda/payload.gz')));
const dir=mkdtempSync(join(tmpdir(),'roboui-check-'));
async function load(){
  try{
    const path=join(dir,'mujoco.mjs');
    writeFileSync(path,pinned.get('engine'));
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
export {mj, pack, manifest};
