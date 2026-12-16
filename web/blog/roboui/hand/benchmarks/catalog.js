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
  dexjoco:{
    hand:'Panda · Allegro Hand',name:'DexJoCo',
    source:'https://github.com/brave-eai/dexjoco/tree/b7ed939d594ab9e0c128315ba0a1076604e3684e/dexjoco1',
    note:['使用 DexJoCo v1.1 的模型和 rand_obj 第 0 回合初态，按原任务条件判定。MuJoCo 3.4.0 在浏览器中运行。画面、手腕输入与触觉读数由 RoboUI 提供。',
      'DexJoCo v1.1 models and rand_obj episode 0 reset, with the original success conditions in MuJoCo 3.4.0. RoboUI provides rendering, wrist controls and contact feedback.'],
    tasks:{
      click_mouse:['移动并点击鼠标','Move and click','把鼠标移入圆垫，按下左键超过 1 mm，显示器变蓝后留在垫内 0.2 秒。','Move the mouse onto the round pad. Press the left button past 1 mm and stay on the pad for 0.2 s after the display turns blue.'],
      water_plant:['给植物喷水','Water the plant','将喷壶对准植物，连续扣住扳机 0.6 秒。喷偏立即结束。','Aim at the plant and squeeze the trigger for 0.6 s. Spraying off target ends the attempt.'],
      fold_glasses:['眼镜装盒','Fold the glasses','将两条镜腿各折过 1.1 rad，把眼镜放进盒中并保持 1 秒。','Fold both arms past 1.1 rad and keep the glasses in the box for 1 s.'],
      pick_bucket:['提起食物桶','Pick up the bucket','先把食品盒装进桶，再提起桶，桶底四角均升高至少 150 mm，食品盒留在桶内。','Place the food in the bucket, then raise all four bottom corners by at least 150 mm with the food inside.'],
      pinch_tongs:['开合夹钳','Pinch the tongs','夹钳至少张开再夹合三次，提起到目标高度并保持 0.6 秒。','Open and close the tongs at least three times. Keep them raised to the target for 0.6 s.'],
      hammer_nail:['敲入钉子','Hammer the nail','用锤子向下敲击，将钉子打入至少 40 mm。','Strike downward with the hammer to drive the nail at least 40 mm.'],
      bimanual_assembly:['双手插销','Insert the peg','对准插孔，将销插到底部并连续接触 0.6 秒。','Align the peg with the socket and touch the bottom for 0.6 s.'],
      bimanual_hanoi:['双手汉诺塔','Tower of Hanoi','把三片圆盘都叠到 C，大盘在下，静置 0.4 秒。大盘压小盘或掉到桌上会失败。','Stack all three discs on C with the largest at the bottom. Settle for 0.4 s. Avoid illegal stacks or discs on the table.'],
      bimanual_unlock_ipad:['双手解锁平板','Unlock the tablet','用右手指尖依次按 1、2、3，等待解锁。输错立即结束。','Touch 1, 2, 3 in order with right fingertips. Wait for unlock. A wrong key ends the attempt.'],
      bimanual_microwave_cook:['双手使用微波炉','Use the microwave','把热狗放入微波炉，完全关门后按启动键。','Put the hot dog inside the microwave, close the door fully and press Start.'],
      bimanual_photograph:['双手拍照','Take a photo','将相机移到目标区，镜头朝 +X，偏差不超过 10°，按下快门。','Place the camera in the target region. Point along +X within 10° and press the shutter.']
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
