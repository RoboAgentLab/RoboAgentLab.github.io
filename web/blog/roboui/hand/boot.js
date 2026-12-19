const query=new URLSearchParams(location.search)
const picker=document.getElementById('suite')

async function launch(){
  const {suites}=await import('./benchmarks/catalog.js?v=8')
  for(const [key,{name}] of Object.entries(suites))picker.add(new Option(name,key))
  const adapted='revobench'
  picker.add(new Option('RevoBench · adapted',adapted))
  picker.add(new Option('DexHand · EFE','dexhand'))
  picker.add(new Option('RoboPianist','robopianist'))
  picker.add(new Option('MyoSuite','myosuite'))
  const current=query.get('suite')
  const bench=Object.hasOwn(suites,current)
  picker.value=bench||current===adapted||current==='dexhand'||current==='robopianist'||current==='myosuite'?current:'lab'
  picker.onchange=()=>{
    const keep=new URLSearchParams(location.search)
    const dest=new URLSearchParams()
    for(const key of ['lang','wrist','view','mode'])if(keep.has(key))dest.set(key,keep.get(key))
    if(picker.value!=='lab')dest.set('suite',picker.value)
    if(!Object.hasOwn(suites,picker.value)){
      const robot=keep.get('robot')
      if(['revo','mx','sharpa'].includes(robot))dest.set('robot',robot)
      else if(picker.value===adapted)dest.set('robot','sharpa')
    }
    location.search=dest
  }
  if(current==='myosuite'){
    await import('./benchmarks/myo/app.js')
  }else if(current==='robopianist'){
    await import('./benchmarks/recital/app.js')
  }else if(current==='dexhand'){
    const css=document.createElement('link')
    css.rel='stylesheet'
    css.href='benchmarks/exam/style.css'
    document.head.append(css)
    await import('./benchmarks/exam/app.js')
  }
  else if(bench)await import('./benchmarks/app.js?v=10')
  else await import('./app.js?v=35')
}

// A failed module import is cached for this document. Reload the selected
// setup on retry so that the module graph can actually be fetched again.
launch().catch(error=>{
  console.error(error)
  const zh=/^zh/i.test(query.get('lang'))
  const load=document.getElementById('load')
  const retry=document.getElementById('retry')
  document.getElementById('main').hidden=true
  document.getElementById('phase').textContent=zh?'加载失败':'Load failed'
  load.hidden=false
  load.querySelector('.spinner').hidden=true
  load.querySelector('b').textContent=zh?'未能加载灵巧手界面':'Could not load hand controls'
  document.getElementById('loadInfo').textContent=zh?'请检查网络后重试。':'Check your connection and try again.'
  retry.textContent=zh?'重试':'Retry'
  retry.onclick=()=>location.reload()
  retry.hidden=false
})
