export const suites={
  bench2dex:{
    hand:'Revo 3 × 2',
    name:'Bench2Dex',
    source:'https://github.com/Bench2Dex/Bench2Dex/tree/1ef5581a0559526c87e923b4f7e1751840c57d94',
    note:['网页改编。双手为 Revo 3 右手与镜像，放在可移动支架上。琴键按原始 USD 尺寸重建，使用 MuJoCo 接触和弹簧。采用原作的判定条件，不能与 Isaac Lab 官方结果直接比较。',
      'Web adaptation. A Revo 3 right hand and its mirror on movable mounts use a MuJoCo keyboard reconstructed from the USD dimensions. The evaluator follows the original conditions. Results are not comparable to Isaac Lab benchmark scores.'],
    tasks:{
      '79':['79 · 双手弹琴','79 · Piano duet',
        '双手各弹 C C G G A A G。每次按下超过 4 mm，重复音先松到 2 mm 以下，最后保持 0.5 秒。',
        'Play C C G G A A G on each side. Press past 4 mm, release below 2 mm for repeats, then hold 0.5 s.']
    }
  },
  shadow:{
    hand:'Shadow Hand',name:'Shadow Hand',
    source:'https://github.com/Farama-Foundation/Gymnasium-Robotics/tree/600a0b425b5a8df64927c88feb9f8b36d9bfeeb6/gymnasium_robotics/envs/shadow_dexterous_hand',
    tasks:{
      reach:['五指对位','Reach','让五指尖靠近对应色环。五点合并误差小于 10 mm。','Move all five tips to their matching rings. Combined error below 10 mm.'],
      'block-rotatez':['方块 · 绕 Z 轴','Block · rotate Z'],
      'block-rotateparallel':['方块 · 平行朝向','Block · rotate parallel'],
      'block-rotatexyz':['方块 · 任意朝向','Block · rotate XYZ'],
      block:['方块 · 位姿','Block · full pose'],
      'egg-rotate':['蛋 · 转动','Egg · rotate'],
      egg:['蛋 · 位姿','Egg · full pose'],
      'pen-rotate':['笔 · 转动','Pen · rotate'],
      pen:['笔 · 位姿','Pen · full pose']
    }
  },
  adroit:{
    hand:'Adroit Hand',name:'Adroit',
    source:'https://github.com/Farama-Foundation/Gymnasium-Robotics/tree/600a0b425b5a8df64927c88feb9f8b36d9bfeeb6/gymnasium_robotics/envs/adroit_hand',
    tasks:{
      door:['开门','Open the door','操作把手，将门拉开至铰链角度至少 1.35 rad。','Turn the handle and pull the door open to a hinge angle of at least 1.35 rad.'],
      relocate:['搬球','Relocate the ball','把球移向绿色目标，球心距目标小于 100 mm。','Move the ball within 100 mm of the green target.'],
      hammer:['锤钉','Hammer the nail','用锤子把钉子敲进木板，使钉子与目标点的距离小于 10 mm。','Drive the nail into the board until the nail is less than 10 mm from its target.'],
      pen:['转笔','Reorient the pen','对齐右侧示范方向，轴向相似度大于 0.95，笔心偏移小于 75 mm。','Match the reference pen with axis similarity over 0.95 and center error below 75 mm.']
    }
  }
}
export function goalText(cfg,t) {
  const row=suites[cfg.suite].tasks[cfg.id.slice(cfg.suite.length+1)]
  if(row.length===4)return t(row[2],row[3])
  const obj=cfg.id.split('-')[1], shape=t({pen:'笔',egg:'蛋',block:'方块'}[obj],obj)
  const limit=Math.round(cfg.distance*1000)
  return t('在掌中转动'+shape+'，与半透明目标的角误差小于 0.1 rad'+
    (cfg.ignoreZ?'（忽略绕 Z 轴旋转）':'')+(cfg.position?'，位置误差小于 '+limit+' mm。':'，只考察朝向。'),
    'Turn the '+shape+' within 0.1 rad of the translucent target'+(cfg.ignoreZ?' ignoring Z rotation':'')+
    (cfg.position?' and within '+limit+' mm of its center.':' (orientation only).'))
}
