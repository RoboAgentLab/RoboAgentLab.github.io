// Display only current task criteria. Reading this panel never advances time.
export function dexReport(cfg,t,out) {
  out.className='readout dexReport'
  const held=m=>t('持续 ','Held ')+(m.stable||0)+' / '+m.required
  const mark=(yes,zh,en)=>t(zh,en)+(yes?' ✓':' —')
  const branches={
    click_mouse:m=>[mark(m.inside,'垫内','On pad'),mark(m.blue,'已点击','Clicked')],
    water_plant:m=>[mark(m.inside,'对准','Aimed'),m.failure?t('喷偏','Missed'):held(m)],
    fold_glasses:m=>[t('折叠 ','Folded ')+(m.folded||0)+' / 2',mark(m.inside,'盒内','In case')],
    pick_bucket:m=>[mark(m.inside,'桶内','Inside'),Math.round(1000*m.lift)+' / 150 mm'],
    pinch_tongs:m=>[t('夹合 ','Pinches ')+m.pinches+' / 3',mark(m.lifted,'提起','Lifted')],
    hammer_nail:m=>[t('深度 ','Depth ')+(m.depth*1000).toFixed(1)+' / 40 mm'],
    bimanual_assembly:m=>[t('底部接触 ','Contact ')+m.stable+' / 30'],
    bimanual_hanoi:m=>[t('C 柱 ','Post C ')+m.towers[2].length+' / 3',m.failure?
      (m.failure==='disk_on_table'?t('掉落','Dropped'):t('叠放错误','Illegal stack')):held(m)],
    bimanual_unlock_ipad:m=>[m.failure?t('密码错误','Wrong key')+' · '+m.wrong:
      t('输入 ','Code ')+cfg.ref.password.map((_,i)=>m.entered[i]??'–').join('  ')],
    bimanual_microwave_cook:m=>[mark(m.inside,'食物入炉','Inside'),mark(m.closed,'关门','Closed'),mark(m.start,'启动','Start')],
    bimanual_photograph:m=>[mark(m.inside,'目标区','In zone'),m.angle.toFixed(1)+'° / 10°',mark(m.shutter,'快门','Shutter')]
  }
  return ({metrics:m})=>{
    const rows=branches[cfg.native](m)
    if(['click_mouse','fold_glasses','pinch_tongs'].includes(cfg.native)&&m.stable)rows.push(held(m))
    out.classList.toggle('fail',!!m.failure)
    out.classList.toggle('ok',m.success)
    out.textContent=rows.join('\n')
  }
}
