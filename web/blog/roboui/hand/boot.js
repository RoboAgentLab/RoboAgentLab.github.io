import { suites } from './benchmarks/catalog.js?v=8'
const picker=document.getElementById('suite')
for(const [key,{name}] of Object.entries(suites))picker.add(new Option(name,key))
const query=new URLSearchParams(location.search)
const current=query.get('suite')
const bench=Object.hasOwn(suites,current)
picker.value=bench?current:'lab'
picker.onchange=()=>{
  const keep=new URLSearchParams(location.search)
  const dest=new URLSearchParams()
  for(const key of ['lang','wrist','view','mode'])if(keep.has(key))dest.set(key,keep.get(key))
  if(picker.value!=='lab')dest.set('suite',picker.value)
  location.search=dest
}
if(bench)await import('./benchmarks/app.js?v=9')
else await import('./app.js?v=9')
