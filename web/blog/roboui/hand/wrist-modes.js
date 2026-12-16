// Different input conventions share one absolute target, transform and clock.
// These are interaction adaptations, not the source benchmarks' controllers.
export const wristModes = {
  jog: ['点动','Jog','Skydive',
    '选平移或旋转和步长，按目标轴的正负键。接触后先试 1 mm 或 1°。',
    'Choose Move or Rotate, a step, then an axis and sign. Start with 1 mm or 1° near contact.'],
  keys: ['键盘','Keys','GUMI',
    '在画面上点一下取得焦点。A/D、S/W、Q/E 分别沿 X、Y、Z 减小/增大一个步长。选择旋转后，同样的键控制 Rx、Ry、Rz。每次短按，等执行完再按。',
    'Click the viewport to focus. A/D, S/W and Q/E decrease/increase X, Y and Z. In Rotate the pairs operate Rx, Ry, Rz. Tap once and wait for motion to finish.'],
  drag: ['拖动','Drag','Panda Drag',
    '在画面中拖动可平移手腕，右侧 Z 条上下拖动升降。选择旋转后，横拖调 Ry、竖拖调 Rx，右侧调 Rz。松手执行，Esc 取消。按住空格拖动可转相机。',
    'Drag in the image for XY and drag the right Z rail vertically for height. In Rotate, drag horizontally for Ry, vertically for Rx or use the rail for Rz. Release to apply. Esc cancels. Space-drag orbits.'],
  gizmo: ['三维轴','3D axes','RoboSimStudio',
    '拖动腕部彩色轴的圆形端点，沿轴移动。旋转时拖动对应的圆弧端点，向右增加角度。松手执行。拖动空白处转相机。',
    'Drag a colored endpoint along its axis. In Rotate, drag an arc endpoint to the right to increase its angle. Release to apply. Drag empty space to orbit.'],
  point: ['点选','Point','TidyBot',
    '推荐俯视。点击画面选择腕部在当前高度平面上的 XY，选 Z 后点 ± 改高度。也可选 X、Y 微调位置，或选 Rx、Ry、Rz 调整姿态。确认圆点位置再点执行。圆点是腕部基点，保留腕部到指尖的偏移。Esc 清空。',
    'Use Top. Click to preview the wrist XY in the current height plane, then use ± on Z for height. Choose X or Y to fine-tune position or Rx, Ry, Rz to set orientation. Check the marker and Execute. The marker denotes the wrist base. Account for the fingertip offset. Esc clears.'],
  path: ['航点','Path','RoboARCade / UIverse',
    '点画面预览目标手腕 XY，选择 X、Y、Z 用 ± 微调位置，选 Rx、Ry、Rz 调姿态。点「记点」保存完整位姿，再预览下一点。可撤销。只执行已记录的点，逐点检查可达性，按 Esc 可停止后续航点。',
    'Click for wrist XY, then use ± on X, Y, Z for position or Rx, Ry, Rz for rotation. Add each full pose to the queue. Undo removes the last. Run follows saved points only, checking reach at each step. Esc stops after the current segment.'],
  pose: ['位姿','Pose','InSpatio',
    '按 X Y Z Rx Ry Rz 输入相对初始位姿的绝对目标，前三个数为毫米，后三个为度。可整行粘贴。检查预览后点执行或按 Enter。Esc 还原输入。',
    'Type or paste a complete target relative to home in X Y Z Rx Ry Rz order (mm then degrees). Review and press Execute or Enter. Esc restores the inputs.'],
  sliders: ['滑杆','Sliders','Strands',
    '在平移和旋转间切换，三条滑杆设置相对于初始位姿的绝对目标。松手执行，方向键可微调。',
    'Switch between Move and Rotate. Three sliders set absolute targets relative to home. Release to apply. Use arrow keys for fine adjustment.']
}

export function wristText({zh,wrist='jog'},bounds) {
  if(!Object.hasOwn(wristModes,wrist))wrist='jog'
  const mode=wristModes[wrist]
  const limits=bounds?.map(([lo,hi],i)=>['X','Y','Z','Rx','Ry','Rz'][i]+' ['+lo+', '+hi+']').join('  ')
  return [
    (zh?'手腕 · ':'Wrist · ')+mode[zh?0:1]+' · '+mode[2]+'\n'+mode[zh?3:4],
    zh?'手腕以初始位置为零点。俯视时 +X 向右、+Y 向上、+Z 抬起。姿态为桌面坐标的 Rx、Ry、Rz（°），按 Z、Y、X 合成。如有「平移 ⇄」，点它切换到旋转。先小幅调整，超出可达范围时缩小动作。':
      'Wrist targets are relative to the initial pose. In Top, +X points right, +Y up, +Z lifts. Rx, Ry, Rz are in degrees about table axes, composed as Rz Ry Rx. Use Move ⇄ when available to switch to rotation. Reduce the motion if unreachable.',
    limits
  ].filter(Boolean).join('\n')
}
