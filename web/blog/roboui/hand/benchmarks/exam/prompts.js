export const taskTitles={
  essential_cube_layer:['Cube layer reversal','翻转魔方顶层'],
  essential_cube_reorient:['Reorient a marked ball','旋转标记球'],
  essential_held_joystick:['Tilt a handheld joystick','依次拨动摇杆'],
  essential_pen_regrasp:['Regrasp a pen','调整握笔姿势'],
  essential_rotary_gait:['Turn an encoder knob','接力转动旋钮'],
  essential_two_object:['Separate two walnuts','单独放下一颗核桃'],
  assemble_hamburger:['Assemble a hamburger','叠放汉堡'],
  batter_whisk:['Whisk batter','搅拌面糊'],
  bicycle_pump_stroke:['Pump a tire','给轮胎充气'],
  binder_page_load:['Load two binder pages','装入活页纸'],
  book_page_turn:['Turn one page','翻过一页书'],
  boot_sole_brush:['Brush a boot sole','清理靴底'],
  coffee_stir:['Stir milk into coffee','搅拌牛奶咖啡'],
  drying_rack_unfold:['Unfold a drying rack','展开晾衣架'],
  envelope_letter_insert:['Insert a letter','将信装入信封'],
  fan_guard_install:['Fit a fan guard','安装风扇护罩'],
  grinder_crank:['Crank a coffee grinder','手摇磨豆'],
  jar_lid_open:['Open a jam jar','打开果酱瓶'],
  pancake_serve:['Serve a pancake','盛出煎饼'],
  paper_half_fold:['Fold a sheet in half','将纸对折'],
  paper_staple:['Staple three sheets','装订三张纸'],
  picture_hang:['Hang a picture','挂画'],
  pot_shelf_transfer:['Put a pot on a shelf','将锅放上架'],
  ram_module_install:['Install a memory module','安装内存条'],
  remote_battery_swap:['Replace a battery','更换遥控器电池'],
  stool_brace_insert:['Fit a stool brace','安装凳子横撑'],
  sweep_dustpan:['Sweep into a dustpan','扫入簸箕'],
  tray_glass_carry:['Carry two glasses','端稳两杯水'],
  usb_plug_insert:['Connect a USB cable','插入 USB 插头'],
  vacuum_bin_reseat:['Refit the dust bin','取下并装回尘盒']
}
export const robots={sharpa:'Sharpa Wave',wuji:'Wuji Hand 2.2'}
// The native task catalog specifies a parked second arm for these scenes.
// Keep its actuators available for inspection. The checker remains authoritative.
export const parked=new Set(['bicycle_pump_stroke','boot_sole_brush','coffee_stir','envelope_letter_insert',
  'jar_lid_open','pancake_serve','paper_staple','remote_battery_swap','usb_plug_insert'])
export const summaries={
  assemble_hamburger:'Stack the patty, cheese, tomato, lettuce and top bun on the plate.',
  batter_whisk:'Whisk the batter, drain the whisk and lay it down.',
  bicycle_pump_stroke:'Lock the hose, pump 28 full strokes, unlock and disconnect.',
  binder_page_load:'Open the rings, fit both pages and close the rings.',
  book_page_turn:'Turn the right page to show pages 6 and 7. Move clear.',
  boot_sole_brush:'Brush all six clods off the sole into the tray.',
  coffee_stir:'Stir six times. Lay the spoon beside the mug.',
  drying_rack_unfold:'Unfold the drying rack and stand it on its legs.',
  envelope_letter_insert:'Slide the folded letter inside the envelope.',
  fan_guard_install:'Fit the front guard onto the desk fan.',
  grinder_crank:'Steady the grinder. Crank twice clockwise and release.',
  jar_lid_open:'Open the jar. Set the lid upright on the counter and let go.',
  pancake_serve:'Use the spatula to move the pancake to the plate.',
  paper_half_fold:'Fold the free half over the fixed half and press the crease.',
  paper_staple:'Align the three sheets. Staple one corner and release.',
  picture_hang:'Hang the frame on both wall hooks.',
  pot_shelf_transfer:'Lift the pot by both handles and place it on the shelf.',
  ram_module_install:'Take the RAM from its holder and fit it in the outer slot.',
  remote_battery_swap:'Replace the battery and latch the remote cover.',
  stool_brace_insert:'Fit the cross brace into the stool frame.',
  sweep_dustpan:'Sweep all six pieces into the pan, then lift it.',
  tray_glass_carry:'Carry both glasses on the tray around the bottle.',
  usb_plug_insert:'Lift the plug at least 3 cm. Use the rightmost port.',
  vacuum_bin_reseat:'Remove the dust bin, then reinstall it.',
  essential_cube_layer:'Turn the top 90° counterclockwise, return, then repeat and hold. Keep the base still.',
  essential_cube_reorient:'Turn the ball 90° toward the fingers, 90° toward the thumb, then return. Hold each pose.',
  essential_held_joystick:'Tilt halfway toward the wrist, pinky, fingers and thumb. Pause at each point and recenter.',
  essential_pen_regrasp:'Slide the pen 3 cm toward the tips. Rotate 45° and hold its band in a three-finger grasp.',
  essential_rotary_gait:'Turn clockwise twice, with at least four finger handoffs. Reverse one turn and hold.',
  essential_two_object:'Rotate A a quarter turn and back. Release A into the tray. Keep B still throughout.'
}

export function promptFor(cfg,{layout,touch,dual}) {
  const mode=layout==='keys'?'Dex RUA keyboard panel':'Joint target panel'
  const lines=[
    'Use only the visible RoboUI Hands simulation in the current tab. This is a browser-only task. Do not switch windows, inspect source, call APIs, run scripts or use a saved solution.',
    'DexHand / '+cfg.task+' / '+robots[cfg.hand]+' / '+mode+' / '+(touch?'Vision + contact force':'Vision only')+'.',
    'Goal: '+cfg.instruction.trim(),
    'Keep this task, hand, interface and feedback mode selected. Do not reset or retry. Work from the four views. Click a view to enlarge it and click again to return. H toggles the fingertip cameras. Start with a small action. Wait for each action to finish. Compare the next frame with the previous one before continuing.',
    touch?'Each digit bar reports summed normal contact force in N. It can include contact with the table. Check that the object follows the fingers.':'Use visual motion to judge opposition, contact, lift and release.',
    parked.has(cfg.task)?'Use the right hand. Keep the left arm parked and clear of the objects.':dual?'The scene has two hands. Use the hand selector before moving.':'Use the right hand.',
    cfg.locked?'The six wrist targets are fixed by the task. Keep the initial hold. Prefer small changes to one finger at a time.':'The wrist is movable. Recheck the gripper and object after each motion.'
  ]
  if(layout==='keys'){
    if(dual)lines.push('1 left, 2 right, 3 both. Only selected targets change.')
    lines.push('4 fine, 5 medium, 6 coarse. Each tap sends one command. Choose the duration before moving. Space holds the current motor targets for that duration.')
    if(!cfg.locked)lines.push('World frame at start. W/S = +X/−X, A/D = +Y/−Y, Q/E = −Z/+Z. J/L = −/+ roll, K/I = −/+ pitch, U/O = −/+ yaw. M toggles wrist axes. Fine is 10 mm or 5°. A limit notice means the requested pose was only partially reached.')
    lines.push('C, V, B, N and P select index, middle, ring, thumb and pinky. F/G extends/flexes that finger. R/T changes its base angle. The finger commands adjust the live targets. 7 pinch, 8 tripod, 9 wrap and 0 hook set a new posture at 35%. X/Z curls/loosens and Y opens. These whole-hand commands replace individual trims and may release a held object.')
  } else {
    lines.push('Select a hand and finger'+(cfg.locked?'':' or Arm')+'. Use a slider or numeric field to stage an absolute joint target. Degrees are angular positions and mm are linear positions. Stage several fingers or both hands together. Apply moves them together over the selected duration. Discard cancels only uncommitted edits. To let the simulation settle, click Hold without changing the targets.')
  }
  lines.push('The simulation advances only during commands. The native scene allows up to '+cfg.budget+' control ticks of '+(cfg.dt*cfg.substeps*1000)+' ms. The step counter is ticks, not clicks. Monitor the stage counter. Stop on the first terminal result. If still incomplete when you have to stop, click Finish once. Report the displayed outcome and stage. Only a Success verdict is a pass.')
  return lines.join('\n\n')
}
