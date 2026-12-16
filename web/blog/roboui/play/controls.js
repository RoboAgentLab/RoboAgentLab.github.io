export const controls = [
  {
    "id": "rp-xyz",
    "name": "Panda XYZ",
    "source": "vegetabledogzy/robo-panda",
    "zh": "点左臂或右臂，选毫米步长，点 X、Y、Z 的正负键。俯视时 X+ 向下，Y+ 向右，Z+ 抬高。点张开或夹紧。滑杆可调手腕角度。",
    "family": "native",
    "embedded": true,
    "en": "Choose an arm and a step in mm. In Top view, X+ moves down the image, Y+ goes right and Z+ raises the hand. Jog with + and −, use Open and Close for the gripper, and adjust rotation with the wrist sliders. Use 1 or 5 mm near contact."
  },
  {
    "id": "rp-drag",
    "name": "Panda Drag",
    "source": "vegetabledogzy/robo-panda",
    "zh": "选择左臂或右臂。拖动主画面或指尖小窗平移，拖主画面右缘的竖条升降。横向拖动夹爪滑杆开合，其他滑杆调整手腕。微调会缩小位移。",
    "family": "native",
    "embedded": true,
    "en": "Select an arm. Drag in the main view or its fingertip view for planar motion. Drag the vertical bar along the right edge for height, the horizontal grip slider for the fingers and the wrist sliders for orientation. Enable Fine for small adjustments."
  },
  {
    "id": "gumi",
    "name": "GUMI",
    "source": "showlab/Show-Harness",
    "zh": "若界面显示 IDLE，先点 START。上排中间看两臂和物体，左、右两侧分别看左腕和右腕。下排左右两组按钮各控制一只手臂。左右臂分别用 WASD 和 IJKL 控制前左后右，Q/E 和 U/O 控制升降。GRASP 合拢，RELEASE 张开，STILL 保持。动作先暂存，点中间的 COMMIT 或按 Enter 同步执行。",
    "family": "step",
    "embedded": true,
    "en": "Press START if idle. The middle camera shows the whole table, with a fingertip view on either side. Choose actions separately for each arm. WASD and IJKL move in the plane. Q/E and U/O raise or lower the hands. GRASP closes, RELEASE opens. Press COMMIT or Enter to send the queued pair. Wait for the cameras to update."
  },
  {
    "id": "ui",
    "name": "UIverse",
    "source": "ICLWorld/ICLWorld",
    "zh": "给左右臂分别选动作。点 Add 将动作加入队列，确认队列后点 Commit 执行。可以先调步长。",
    "family": "step",
    "embedded": true,
    "en": "Choose left and right actions, set the step size, then use Add. Inspect the queue and press Commit to execute it. Check the cameras after each short sequence. A selection alone does not move the arms."
  },
  {
    "id": "sky",
    "name": "Skydive",
    "source": "619lyz/skydive-in-robotics",
    "zh": "主视角和末端近景可以互换。点平移步长（1、2、5、10、20、50 mm），或输入自定义值（大于 0，最多 100 mm）。点 X、Y、Z 的 − 或 + 移动。初始主视角下，X+ 朝画面下方，Y+ 朝右，Z+ 抬高。Rx、Ry、Rz 按角度微调。用夹爪按钮控制开合。",
    "family": "step",
    "embedded": false,
    "en": "Select a translation step (1, 2, 5, 10, 20 or 50 mm) or type a positive value up to 100 mm. Click + or − on X, Y or Z to move. In the initial main view, X+ moves down the image, Y+ moves right, and Z+ raises the hand. Rx, Ry, Rz tilt the wrist in degrees. Use the gripper buttons to open or close. Swap the main and detail views to check alignment. Joint readings are read-only."
  },
  {
    "id": "touch",
    "name": "Skydive Touch",
    "source": "gulucaptain/skydive-GUI",
    "zh": "主视角和末端近景可以互换。点平移步长（1、2、5、10、20、50 mm），或输入自定义值（大于 0，最多 100 mm）。点 X、Y、Z 的 − 或 + 移动。初始主视角下，X+ 朝画面下方，Y+ 朝右，Z+ 抬高。Rx、Ry、Rz 按角度微调。用夹爪按钮控制开合。触觉面板显示两侧指尖接触力，注意观察数值和画面。",
    "family": "step",
    "embedded": false,
    "en": "Select a translation step (1, 2, 5, 10, 20 or 50 mm) or type a positive value up to 100 mm. Click + or − on X, Y or Z to move. In the initial main view, X+ moves down the image, Y+ moves right, and Z+ raises the hand. Rx, Ry, Rz tilt the wrist in degrees. Use the gripper buttons to open or close. Swap the main and detail views to check alignment. Joint readings are read-only. Watch the two finger contact readings in newtons. Verify the grasp visually before lifting."
  },
  {
    "id": "nebius",
    "name": "LeIsaac",
    "source": "nebius/nebius-physical-ai",
    "zh": "点 Focus workspace 或主画面，再按键或点击键帽。W/S、A/D、Q/E 分别控制 X、Y、Z 正负方向，Step 控制移动步长。U 张开，O 闭合。",
    "family": "step",
    "embedded": false,
    "en": "Click Focus workspace or a camera. Change Step, then click a keycap or press W/S, A/D, Q/E for the positive and negative directions of X, Y, Z respectively. U opens and O closes the gripper."
  },
  {
    "id": "bigym",
    "name": "BiGym 2.0",
    "source": "swirl-uk/BiGym2",
    "zh": "左右两侧分别控制左臂和右臂。先选 1、2 或 3 cm。点 Fwd、Back、Left、Right，或拖动圆摇杆并松开。Up、Down 控制高度。Open 张开，Grab 合拢。Yaw、Tip、Roll 每次转 15°。",
    "family": "step",
    "embedded": true,
    "en": "Use the left or right pad for that hand. Choose 1, 2 or 3 cm. Tap a direction or drag and release the joystick. Up and Down adjust height. Open and Grab control grip. Yaw, Tip and Roll turn the wrist in 15° increments."
  },
  {
    "id": "roboclock",
    "name": "RoboClock",
    "source": "roboclockai/roboclock",
    "zh": "点主画面聚焦。按 1 选左臂，2 选右臂，3 双臂同步。W/S 前后、A/D 左右、R/F 上下，每次 20 mm。按住 Shift 缩小到 5 mm。Space 切换夹爪开合。也可点击右侧键帽。Q/E 转向，单臂 I/K 和 J/L 控制俯仰与滚转。",
    "family": "step",
    "embedded": true,
    "en": "Focus the camera. Select 1 for left, 2 for right, 3 for both. Use W/S, A/D and R/F to move in 20 mm steps. Hold Shift for 5 mm. Space toggles grip and Q/E turns the hand. The on-screen keycaps work too."
  },
  {
    "id": "timed",
    "name": "Timed Waypoints",
    "source": "RoboAgentLab/RoboAgentLab.github.io/tree/main/playground",
    "family": "target",
    "en": "Read the live tool position in world mm. Add point copies the current or last planned position. Edit X, Y, Z and travel seconds. Stop settles, Pass moves through, and Open or Close changes the gripper after arrival when available. Run next executes one point. Run plan executes the remaining rows. You can pause or edit future rows during motion. Use the wrist picture to check contact.",
    "zh": "读取末端的世界坐标（毫米）。点 Add point 复制当前位置或最后一个计划点，编辑 X、Y、Z 和运动秒数。Stop 停稳，Pass 连续经过，夹爪可动时 Open 或 Close 在到达后执行。Run next 执行一点，Run plan 执行剩余点。运动中可以暂停或修改后续行。通过腕部图像核对接触。"
  },
  {
    "id": "via",
    "name": "VIA",
    "source": "hengyuan-hu/via",
    "zh": "在点云里拖动目标夹爪或点 X、Y、Z 的 + / − 调整航点。按 G 切换目标夹爪的开合状态。按 R 进入旋转模式，Esc 退出。检查目标预览，再点 Execute Waypoint 下发。不要点 End Episode。",
    "family": "target",
    "embedded": false,
    "en": "Drag the target gripper in the point cloud or nudge X, Y and Z. G toggles its grip. R enters rotation mode and Esc leaves it. Check the preview, then click Execute Waypoint."
  },
  {
    "id": "arc",
    "name": "RoboARCade",
    "source": "Satvik1701/RoboARCade",
    "zh": "按 Tab 切换左右臂，确认左栏 Commanding 指向要操作的手臂。在点云里拖动目标夹爪或点 X、Y、Z 的 + / − 调整航点。按 G 切换目标夹爪的开合状态。按 R 进入旋转模式，Esc 退出。检查目标预览，再点 Execute Waypoint 下发。不要点 End Episode。",
    "family": "target",
    "embedded": true,
    "en": "Use Tab to select an arm and check the Commanding label. Drag the target gripper in the point cloud or nudge X, Y and Z. G toggles its grip. R enters rotation mode and Esc leaves it. Check the preview, then click Execute Waypoint."
  },
  {
    "id": "rss",
    "name": "RoboSimStudio",
    "source": "robosimstudio/robosimstudio",
    "zh": "用 Move 拖动彩色坐标轴，松开后提交。空白处拖动调节相机。Rotate 用于旋转目标。Open 和 Close 控制夹爪。",
    "family": "target",
    "embedded": false,
    "en": "Select Move or Rotate. Drag a colored handle and release to send the change. Drag the background to orbit the camera. Use Open and Close for the gripper. You can also focus Move and use the arrows and Page Up or Page Down."
  },
  {
    "id": "urai",
    "name": "URAI",
    "source": "HexaFuture/URAI",
    "zh": "先选机械臂。用 Pick and place 从物体拖到放置点。用 Line grasp 沿物体画短线，夹爪会在中点闭合并抬起。用 Path brush 点选或画路径，可调离表面高度。关闭 Auto-execute 后，先检查预览，再点 Execute。",
    "family": "pixel",
    "embedded": true,
    "en": "Choose an arm. In Pick and place, drag from the object to the drop point. In Line grasp, draw a short line across the object to grasp at the midpoint and lift. In Path brush, trace a path and adjust Height above surface. If Auto-execute is off, review the preview and click Execute."
  },
  {
    "id": "tidy",
    "name": "TidyBot",
    "source": "jimmyyhwu/tidybot",
    "zh": "选择操作模式后，在画面中点选位置。0 为移动，1 为依次选拾取点、放置点，Enter 发送，Esc 清除选点。",
    "family": "pixel",
    "embedded": false,
    "en": "Select 0 (Move) and click a point to position the hand above it. For 1 (pick and place), select the pickup and drop locations in order. Enter sends the selection and Esc clears it."
  },
  {
    "id": "butler",
    "name": "RobiButler",
    "source": "threefruits/zoom_robot_interface",
    "zh": "在画面中点击目标位置，Move 菜单中的 Selected point 会移动到选点上方。Pick 和 Place 分别对当前选点执行拾取和放置。",
    "family": "pixel",
    "embedded": false,
    "en": "Click the desired point on the image. Use Move and Selected point to approach from above. Pick and Place apply to the selected location. Check the new view between actions."
  },
  {
    "id": "moss",
    "name": "MOSS × Jev",
    "source": "metrox-eth/moss-jev",
    "zh": "有对象列表时，先选择目标，再点击可用的动作按钮。PICK 抓取，CARRY 搬运，LOWER 放低，RELEASE 松开。每次检查画面和执行记录。手动区可微调。对象技能使用仿真器提供的物体位置。",
    "family": "skill",
    "embedded": false,
    "en": "Choose a named object, then choose an enabled skill. PICK closes and lifts, LOWER descends, RELEASE opens. Check the camera and log after each command. Use the manual controls to adjust. Object-aware skills use simulated object positions."
  },
  {
    "id": "rpent",
    "name": "Lento",
    "source": "RLinf/RPent",
    "zh": "在原语列表中选择操作，按表单标明的单位填写参数，再点 Execute。move_delta 的平移单位是毫米。夹爪开度 0 表示合拢，1 表示张开。对象技能会使用仿真器提供的物体位置。",
    "family": "skill",
    "embedded": false,
    "en": "Choose a primitive, fill in its arguments in the units shown and click Execute. The translation for move_delta is in millimeters. Grip opening ranges from 0 closed to 1 open. Object-aware skills use simulated object positions."
  },
  {
    "id": "yam",
    "name": "YAM",
    "source": "i2rt-robotics/i2rt",
    "zh": "仅在本页仿真中勾选 Alignment Confirmed，点 Enable Robot。用 IK control 拖动彩色坐标轴。夹爪开度 0 表示合拢，1 表示张开。",
    "family": "target",
    "embedded": false,
    "en": "Only inside this simulated tab, select Alignment Confirmed and Enable Robot, then IK control. Drag the colored position or rotation handles. Gripper position is 0 closed to 1 open. The arm uses end-effector targets."
  },
  {
    "id": "insp",
    "name": "InSpatio",
    "source": "inspatio/InSpatio-R2S2R",
    "zh": "XYZ 适配模式。滑杆设置末端在世界坐标系中的绝对位置，单位为毫米。先对照底部 XYZ，每次改动 5 到 20 mm。用滑杆或左侧输入框修改目标，右侧是实测值。关闭 LIVE 时点 SEND TO SIM 执行整组目标，开启 LIVE 时调整会立即生效。夹爪开度 0 表示合拢，1 表示张开。",
    "family": "position",
    "embedded": false,
    "en": "The XYZ fields set absolute world positions in mm. Compare the measured values to the targets, then change one axis by 5–20 mm. With LIVE off click SEND TO SIM to apply the group. Grip opening ranges from 0 closed to 1 open."
  },
  {
    "id": "strands",
    "name": "Strands",
    "source": "strands-labs/robots",
    "zh": "XYZ 适配模式。滑杆设置末端在世界坐标系中的绝对位置，单位为毫米。先对照底部 XYZ，每次改动 5 到 20 mm。拖动滑杆直接执行。选中后按方向键微调，Shift 加大步长。夹爪用百分比，0% 合拢，100% 张开。",
    "family": "position",
    "embedded": false,
    "en": "The sliders are absolute X, Y and Z in world millimeters. Start near the displayed value. Drag or focus one and use arrow keys for fine motion. Shift increases the step. The gripper is 0% closed to 100% open."
  }
];
