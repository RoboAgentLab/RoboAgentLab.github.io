# RoboUI Hands

[Try Revo 3 MT](https://roboagentlab.github.io/blog/roboui/hand/?robot=revo&task=gentle) · [Try Revo 3 MX](https://roboagentlab.github.io/blog/roboui/hand/?robot=mx&task=pose) · [Try Sharpa W01](https://roboagentlab.github.io/blog/roboui/hand/?robot=sharpa&task=insert) · [Test cases](https://roboagentlab.github.io/blog/roboui/hand/cases.csv)

The browser runs MuJoCo in a Web Worker. Open the page in a recent desktop browser with WebGL, WebAssembly and DecompressionStream. No Python setup, GPU server, account or robot connection is required.

Pick a hand, task and feedback mode. The **Copy prompt** button describes the current setup in the selected language for a screen-operating agent. The adjacent arrow previews it. An agent needs access to this browser tab. The page does not run a model or send the scene to a remote service.

In **Joint curve**, drag across joints or use the per-joint sliders. The curve spans the individual limits of each joint. You can also paste the complete vector in degrees in the displayed order. Use **Hold** to advance simulation time without changing targets. Physics advances during each action and pauses between actions. Changing hand, task or feedback starts a fresh attempt. Switching tabs, camera or language keeps the attempt.

## Scored exercises

Each exercise has three hand configurations and two observation modes. The feedback setting controls which sensors the operator sees. The simulator, initial pose and referee stay fixed for each hand and task. MT and MX share one Revo 3 mechanism with different sensor layouts. Revo uses a simulated wrist stand with XYZ translation and three hinges. Sharpa uses inverse kinematics on one or both D01-S arms. The tabletop exercises start with an open hand around the object.

| Task | Criterion |
| --- | --- |
| `pose` | Index and thumb pad centers stay 25–35 mm apart for 0.3 s with every hand joint below 0.05 rad/s in speed. |
| `lift` | Hold the blue cup upright within 10° and at least 60 mm above the table for one second. The thumb and another finger must touch the cup, with no table or white cup support. Cup speed must stay below 12 mm/s. |
| `gentle` | Meet the lift rule while keeping the normal load on each distal link at or below 6 N throughout the qualifying second. |
| `nest` | Lift the blue cup, release it inside the upright white cup and let both settle for 0.5 s with less than 8 mm of lateral error. |
| `insert` | Lift the peg, seat it on the socket floor and release. It must stay aligned within 0.9 mm laterally, 0.45 mm vertically and 1.6° of the socket axis for 0.5 s. |

The [referee](../../web/blog/roboui/hand/contacts.js) samples every 5 ms at a 1 ms physics step. Any break resets the hold timer. These are RoboUI browser exercises. Cup and peg assets originate in [Real2Worlds2Real](https://github.com/real2worlds2real/real2worlds2real). Scores apply only to this implementation.

**Finish** closes the attempt. Download the JSON before starting another. The `case_id` joins the bilingual CSV. Each export records the initial state, submitted actions, targets and measured angles, simulated times, hold progress and the verdict. Touch mode includes per-action normal loads, peaks, local wrenches and the final sensor snapshot. Vision-only exports omit the sensor channels. A case link starts the same configuration fresh.

## Wrist controls

Use the wrist selector in any tabletop exercise. It preserves finger targets, contact state and score. The `wrist` link parameter selects one of eight shared interaction patterns. The RevoBench adaptations also offer `dock` for grouped finger control. These reuse RoboUI design ideas with a shared wrist implementation. The [wrist CSV](https://roboagentlab.github.io/blog/roboui/hand/wrist.csv) enumerates interface variants separately from the underlying tasks.

| Link value | Interaction | Reference UI |
| --- | --- | --- |
| `jog` | Move or rotate in discrete steps | Skydive |
| `keys` | A/D, S/W, Q/E, one step per key press | GUMI |
| `drag` | Plane drag and vertical rail | Panda Drag |
| `gizmo` | Projected axes or rotation handles | RoboSimStudio |
| `point` | Project a pixel to the wrist plane, check height, execute | TidyBot |
| `path` | Record, preview and execute ordered wrist targets | RoboARCade and UIverse |
| `pose` | Six absolute values relative to home | InSpatio |
| `sliders` | Direct XYZ or angle targets | Strands |

All wrist commands share the same physical trajectory planner. Positions are millimetres from the initial mount. Rx, Ry and Rz are degrees with rotation composed as Rz Ry Rx. The projected dot is the wrist, so finger contact occurs at a hand-dependent offset. Rotation on Revo is provided by the simulated mount. An unreachable Sharpa target is rejected. A path stops at the first rejected target, terminal outcome or cancellation after the current segment. No waypoint teleports the hand or an object. JSON exports retain the selected method and the measured wrist displacement.

The default `view=both` puts fingertip feedback in curve order below the camera. Δ is the change in normal load since the current command began. In the gentle lift, a red exclamation mark flags loads above 6 N. The column under the pointer follows the pen. Crossed columns use the curve at their centres. Releasing the pen submits one action. Readings stay unchanged during the preview and update during execution. Non-tip contact is reported separately. `view=touch` opens full detail and `view=curve` gives the compact force strip. The vision-only condition never receives tactile arrays.

Run `node playground/hand/wrist-check.mjs` to compare current and target palm frames in free space and reproduce contact on a proximal phalanx.

## Revo touch

[Ten probes](https://roboagentlab.github.io/blog/roboui/hand/?robot=revo&task=probes) is a separate, unscored 41 s demonstration. Each hand has five 4 mm radius spheres following [RevoSim](https://github.com/BrainCoTech/RevoSim) routes. An independent MuJoCo solve per side drives each sphere with a damped spring at 240 Hz. Both use the [BrainCo right-hand geometry](https://github.com/BrainCoTech/brainco-description) with reflection for the left side and side-specific sample IDs and paths. The hand stays open during a sweep. Select a phase, scrub time, pause or change speed. The paused URL links to the selected instant.

Compare [the tips at 2.93 s](https://roboagentlab.github.io/blog/roboui/hand/?robot=revo&task=probes&time=2.93) with [the palms at 32.6 s](https://roboagentlab.github.io/blog/roboui/hand/?robot=revo&task=probes&time=32.6). Select a fingertip row to enlarge it. Select the map to inspect individual samples and regional maxima. Download JSON to capture the displayed instant. Its `hands` array follows left, right order.

- MT has 519 samples per hand and MX has 387. These counts describe sampling locations. Pressure is a unitless overlap estimate, with tangent-plane spreading within each region. The open-hand projection preserves point identity when the hand closes.
- Contact load and six-axis wrenches come from MuJoCo contacts. Force uses N and torque uses N·mm around the distal link origin in the link frame. A palm press can activate the array with zero fingertip load.
- The optical RGB view, 10 × 10 marker displacements and indentation image are browser estimates based on contact geometry and local loads. The display magnifies marker motion fourfold. The estimate is capped at 4 mm. It has no hardware calibration. MuJoCo and the browser optical model can give different results from Isaac Sim and the upstream renderer.
- Sharpa uses the W01 MuJoCo contact arrays, peak slip speed and local wrenches. [Credits and notices](../../web/blog/roboui/hand/credits.txt) include upstream revisions and asset changes.

## Verification and rebuilding

From the site root with the site's normal build dependencies installed, run

```sh
python scripts/build.py
node playground/hand/check.mjs
python -m http.server 8000 --directory _build/site --bind 127.0.0.1
```

Visit [the local hand page](http://127.0.0.1:8000/blog/roboui/hand/). The build copies shared Three.js, validates media hashes and generates the hand CSV. The Node check uses the shipped WASM module and deterministic action sequences. It covers successful and idle submissions, excessive force and empty grasps, observation parity, both sweep layouts, seeking and bilingual prompts. This measures simulator behavior. Model evaluation requires separate runs through visible controls.

The prebuilt browser assets are committed. To regenerate just the robot and object packs in a fresh directory, use Python 3.11, Git and Git LFS. Keep the original packs until the generated versions have been reviewed.

```sh
cache="$(mktemp -d)"
python3.11 -m venv "$cache/py"
. "$cache/py/bin/activate"
python -m pip install mujoco==3.17.0 numpy==2.4.6 Pillow==13.0.0 usd-core==26.11 trimesh==5.2.5 scipy==1.17.1 fast-simplification==0.2.0
python playground/hand/sources.py "$cache"
ASSETS="$cache/assets-v2" BRAIN="$cache/brainco-description" REVO="$cache/RevoSim" OUT="$cache/packed" python playground/hand/pack.py
```

For the runtime, use the unmodified `mujoco.js` and `gzip -n -9 -c mujoco.wasm` from `@mujoco/mujoco@3.17.0`. Compare output files to [hashes.json](hashes.json). Mesh simplification, image codecs and compression can vary across systems. Review any changes, update the corresponding digests and notices, then repeat the build and physics checks.

## RevoBench task adaptations

[Spring dial](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=rotate_knob&mode=touch&wrist=pose&lang=en) · [Guided kettle lid](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=lift_kettle_lid&mode=vision&wrist=jog&lang=en) · [Reference tasks](https://huggingface.co/datasets/BrainCoTech/RevoTac_OXT) · [Dial evidence](https://huggingface.co/datasets/DavidLXu/RevoBench-Refactor/blob/main/meta/acceptance/rotate_knob/physical_report.json)

The [reference collection](https://huggingface.co/datasets/BrainCoTech/RevoTac_OXT/tree/46dcfaa7c2509546b508fdd4d13c98378955e7b9) has 22 episodes. In the [Isaac Sim viewer](https://github.com/BrainCoTech/RevoBench/tree/f1caff4a3cebdb111fc7b274985dc946c90fa787), 15 of these IDs have a [scene](https://github.com/BrainCoTech/RevoBench/tree/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/scenes) and 10 of the 15 also have a [skill](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/skills.py). Reference episodes, bundled scenes and executable skills have different coverage. The viewer does not provide a general evaluation harness. RoboUI uses independent MuJoCo models for these episodes and for additional tasks from the published skills.

Each tabletop exercise starts with the hands open. A Sharpa W01 on a position-controlled arm and a Revo 3 on a moving mount share the object models and goal checks. MT and MX are two sensor configurations with the same Revo geometry. Each model has its own grip calibration. All controller layouts operate the hands through the same solver. A passive MuJoCo joint governs each object. The peg, charger, pen, pipette, drill and pan are free bodies. Touch mode reports contact load summed over finger links separately from fingertip readings. Scores use the local, fixed-start RoboUI protocol and cannot be pooled with official benchmark scores.

[Hand Console](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=install_dimm_power_on&mode=touch&wrist=workbench&lang=en)
adapts the four-view controller and 3D editor illustrated in [Agents for Dexterous Hands](https://yliangwu.github.io/agents-for-dexterous-hands/en.html).
The six hand shapes and 33 grasp families use independent joint targets for each hand model. Click a pose to move, or open **3D hand** to adjust individual joints.
A draft stays in the preview until **Apply pose**. The editor applies one hand at a time. **Combine axes** stages wrist adjustments as one movement.
**Grip** uses each task's calibrated closure targets. **Vision only** omits finger loads.

* `node playground/hand/check-console.mjs` exercises the profiles, prompts, pose catalog and short unsuccessful trials. Supply a directory of task controls as an optional argument to replay complete command sequences.
* `node playground/hand/check-console-rig.mjs` compares the preview matrices and joint anchors with MuJoCo forward kinematics for each pose. Neither check measures agent success.

[RevoBench Direct Control](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=lift_carton&mode=touch&wrist=direct) uses `direct`, `direct-left` or `direct-pair`. Its split buttons mirror the [public viewer](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/viewer.py). Click either half for 2 mm, 1° of wrist rotation or 2° of finger curl, or drag and release. Each finger controls three flexion joints on the selected hand. The upper camera is a fixed top view. The optional Tactile tab reports per-finger contact loads. Apply sends a whole-hand grip and Hold advances the simulation. RoboUI adds an optional Combine axes mode. Stage individual wrist edits and click Move to follow a single coordinated path. Escape discards the target. Changing tabs also discards any uncommitted motion. The browser runs reconstructed MuJoCo fixtures with RoboUI scoring. It doesn't call the Isaac Sim skill scripts.

[Try TacDive](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=rotate_knob&mode=touch&wrist=tacdive-left) with `wrist=tacdive`, `tacdive-left` or `tacdive-pair`. It follows the [TacDive console](https://github.com/flyingc2004/tacdive) interaction design. The five-finger version in RoboUI uses the current hand and MuJoCo fixture. Contact plots use simulated normal force per digit. Vision only hides both the plots and the contact-driven close button. Neither mode shows object poses or proposed grasps.

* Quick translations use world axes. Quick turns use the tool axes. Custom move applies an incremental transform in the chosen frame, in mm and radians. A world turn orbits the task origin. A tool turn keeps the control point fixed. Both hands follow the same change to the controller coordinates.
* Pose uses absolute mm and a WXYZ quaternion relative to the home orientation. Control point corresponds to the other wrist editors. The wrist and grip guide references account for the calibrated palm offset and pivot. Use current reads the command target. Last wrist shift shows the measured change.
* A camera click measures the visible surface. Review a move and select Execute to hover 40 mm above that point, one hand at a time. This path has no obstacle avoidance. Each segment counts. Stop sequence, a hidden tab or loss of focus cancels unissued steps.
* Run `node playground/hand/check-tacdive.mjs` for pose conversions, prompts and input checks. With a trace directory as the first argument, it replays the saved fixture commands through the numeric editor conversions. These are regression tests, independent of agent results.

[Try GraspDock](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=lift_carton&mode=touch&wrist=dock&lang=en). This browser implementation takes the four views, step controls and finger groups from the [GraspDock layout](https://github.com/jinjjm/graspdock/tree/f264629315c8eb7d4c5140773959ef3445143990). It uses each hand's own grasp curves. Grip drives all digits. The four smaller sliders edit disjoint groups, and manual joint adjustments are preserved outside the edited group. Motion advances on commands. In touch mode, Close to contact sends one action per step until each selected hand has at least 0.05 N on its thumb and another finger, or the target reaches 100%. The contact test does not guarantee a secure grasp. Select a point in a lower camera to read the distance to the first visible surface. Exported JSON records surface picks and the interface of each command. Run `node playground/hand/check-dock.mjs` to check both languages, both feedback modes and all hand configurations. `node playground/hand/check-hands.mjs` checks command isolation, rejected moves and bimanual carries with separate grasps and releases.

[Left hand](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=rotate_knob&mode=touch&wrist=dock-left&lang=en) follows the active hand in the RevoTac demonstrations for the knob, drill, pipette, peg and charger. Sharpa controls the existing left W01 and parks the right arm. Revo uses a reflected hand and wrist stage. Both use simulated finger contact loads in GraspDock. No optical maps are inferred for these trials. MT and MX select the same mechanics and contact display here. The target remains 35° counterclockwise for the knob. Left-hand plug and peg insertions run along −Y.

Use `node playground/hand/check-left.mjs` to test the GraspDock steps, prompt directions, parked arm and no-grip controls. Logs carry `roboui-left-v1` and a separate case ID. A link with `wrist=pose` still opens the original right-hand adaptation.

[Two hands](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=pack_groceries&mode=touch&wrist=dock-pair&lang=en) selects a separate GraspDock layout for four tasks. It follows the hand assignments in the [RevoTac demonstration archives](https://huggingface.co/datasets/BrainCoTech/RevoTac_OXT/tree/46dcfaa7c2509546b508fdd4d13c98378955e7b9/RevoTac_OXT). The dimensions, controllers and judges are local reconstructions. Changing the hand setup starts a new episode. Logs use `wrist_ui=dock-pair` and `protocol=roboui-bimanual-v1`. The original single-hand setups keep their URLs and scores.

* For `set_table` and `arrange_condiments`, pick up the mug or salt shaker with the left hand, then the glass or pepper shaker with the right. Each object must stay upright within 16 mm of its mark for one second after release.
* For `pack_groceries`, use the right hand for the drink, both hands for the wide snack tin and the right hand for the milk. Each required hand must pinch its object with the thumb and another finger through the lift. The judge checks support, placement and release of all prior objects before it advances. Contacts with the basket are measured separately for each object.
* For `pan_to_stove`, grip both handles, lift at least 75 mm and lower the pan onto the raised burner. The pan must rest within 19 mm horizontally and 2 mm vertically, tilt less than 5° and stay stable with no hand contact for one second.
* Run `node playground/hand/check-team.mjs` to exercise all four setups with GraspDock step sizes, including wrong-hand and early-release checks.

The standard layouts use `roboui-adaptation-v1`.

* In `tray_carry`, `lift_carton` and `carry_dutch_oven`, both grips must support a common free body. Lift it at least 75 mm and center it within 19 mm of the marker. Set it down level, release both hands and leave it stable for 400 ms. Both portions on the tray must remain supported within 12 mm of their start points. The carton has no handles. The tray and pot grips, placement mark and tolerances are local adaptations.
* Each D01-S arm has its own inverse kinematics. Linked commands move both wrists by the same increment. The Revo version pairs a right hand with a reflected copy on an independent mount. Select Left or Right in GraspDock to trim one wrist or hand. Switching back to Both preserves the wrist difference. Grip sets a common percentage. Joint and synergy edits retain the other targets on each hand. The other editors always act on both hands. The standard touch panel shows right-hand detail and a load count per hand. GraspDock shows both hands’ digit loads.
* The dial uses a tool center on the spindle. All five digits must carry at least 0.05 N for 150 ms. Each must maintain contact over at least 80% of sampled turning steps. Hold 35° ± 2° for 200 ms, release near the target and let the spring settle with at least 50 mm of clearance. Turning back by hand fails the release check.
* [Install RAM and power on](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=install_dimm_power_on&wrist=direct&lang=en) follows the [desktop](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/desktop.py) and [power](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/power.py) skills. Both hands must pinch and press a free DIMM into its socket. Both ends must seat within 1.9 mm across and 1.2 mm vertically, with less than 1.6 mm along the slot at the center and less than 3.5° tilt. After release, lift clear before moving the right hand toward the orange button. The upward-facing switch latches only with at least 3.4 mm of travel and more than 0.15 N from the right index fingertip. Lift the finger and allow the fan to spin above 32.3 rad/s for 0.5 s. The tabletop layout, fan motor and button orientation are specific to the browser adaptation.
* [Type Sharpa](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=type_text&wrist=direct&lang=en) uses 61 physical keycaps with individual slide joints. The [typing skill](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/typing_task.py) supplies key travel thresholds. Type the fixed word `Sharpa` with Shift held for the first letter. A 2 mm downstroke starts a key press. Release to 0.8 mm to re-arm it. Finish with all keys up.
* [Scratch and drum](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=dj_turntable&wrist=direct&lang=en) follows the eight-pad sequence in the [DJ skill](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/turntable.py). Every beat needs left index contact above 0.1 N while the platter moves both ways above 0.5 rad/s. The browser requires 0.08 rad of travel each way to reject vibration. Then strike the correct pad with the right index above 0.05 N and 2 mm of travel.
* [Turn two dice](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=double_dice_reorient&wrist=direct&lang=en) uses two free 28 mm, 25 g dice. As in [Dice](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/dice.py), the upper face normals for left 2 and right 5 must both have Z ≥ 0.985. Each die must contact at least two of the correct thumb, index and middle fingertips above 0.05 N. The web version starts on two stands, mirrors the shared roll around independent wrist pivots and checks the stable grasp continuously for 250 ms.
* [Lift a pot lid](https://roboagentlab.github.io/blog/roboui/hand/?suite=revobench&robot=sharpa&task=lift_pot_lid&wrist=direct&lang=en) uses the [Pot skill](https://github.com/BrainCoTech/RevoBench/blob/f1caff4a3cebdb111fc7b274985dc946c90fa787/src/revobench/appliances.py) as its reference. Thumb, index and middle fingertips must each exert at least 1.95 N on the seated lid. Lift 45 mm along a 60 mm guide for 150 ms, keep contact until seated, release and wait one second. The pot, lid, guide and force measurements belong to this browser model.
* Raise the guided kettle lid by at least 60 mm using the thumb and another finger. Hold it nearly still for 150 ms, lower it in contact and reseat it for 250 ms. Dropping it from height clears progress.

* The portafilter swings about a vertical axle at the brew head. Grip for 150 ms, turn to 30° within 3°, settle for 180 ms, then turn back within 2.5° of home for 250 ms.
* The stapler opens about a horizontal hinge. Raise its lid by at least 23° for 180 ms and close gently until the top contacts the base for 250 ms. Both hinged tools use an enlarged vertical grip and an arc about a calibrated pivot. The score reads the object's joint and contact forces.

* In `insert_peg` and `plug_charger`, lift above 25 mm with the thumb and another finger, then slide the peg 60 mm or both pins 32 mm into the matching openings. We check the tips and each shaft at the opening.
* In `insert_pen`, lift the marker over 65 mm, align it above the holder and insert at least 48 mm. The marker has a wide grip and flat nib. The holder has an open bore with a non-slip base.
* In these three insertion tasks the object must clear the desk for 150 ms in hand, stay inserted for 100 ms and remain seated, stable and out of contact with the hand for 300 ms. Tool load on the stand above 20 N or hand or arm contact on the stand or table above 0.1 N ends the attempt. These limits, part dimensions and grip sleeves belong to the RoboUI adaptation.

* In `stack_blocks`, two cubes and a cylinder move independently. Lift by at least 60 mm and lower above the support. A 700 ms hands-off test at each level checks direct physical support from the piece below, footprint, drift of the bottom cube, tilt and velocity.
* In `kitchen`, carry a potato and two meat pieces from a shallow pan into an enamel bowl. The rigid food portions fit the two test hands. Each must clear 110 mm and come to rest in the bowl. The reconstructed pan and shapes differ from the demonstration.
* In `set_table` and `arrange_condiments`, each vessel is an independent six-axis body. Lift each in order by more than 45 mm with opposing fingers. Center over its spot, set down within 16 mm and 10° of upright and release. The order is mug then goblet or salt then pepper.
* In `pack_groceries`, the drink can, milk and snack jar have three target areas inside one shallow basket. Release within 46 mm of the basket floor. Each object must settle on its base in the basket within 38 mm per horizontal axis. These three exercises recheck every previously released object during each 350 ms hands-off dwell.
* In `pour_can`, 64 distinct spherical grains start inside the open can. Lift 75 mm, tip into a fixed bowl, replace the can within 40 mm horizontally, 25 mm vertically and 15° of upright, then release. At least 52 of the same grains must stay inside below 20 mm/s for the final second. This follows the [provisional can criteria](https://huggingface.co/datasets/DavidLXu/RevoBench-Refactor/blob/main/meta/acceptance/pour_can/physical_report.json).
* In `kettle_pour`, tilt a kettle with a physical spout above a cup. The RoboUI exercise uses 32 grains and requires at least 26 to settle, with the same return check. Both models use passive MuJoCo spheres with frictionless contacts and translational drag. They represent discrete grains.
* In `hammer`, lift over 150 mm, align the hammer face and drive a nail along its 70 mm slide. A straight downward command of at least 25 mm uses a faster profile. The judge requires measured face speed of at least 65 mm/s, a contact of at least 0.8 N and 69 mm travel, followed by raising the face 45 mm clear for 250 ms. A bare hand or a displaced nail before the strike fails.
* In `cup_hang`, lift over 70 mm, tilt the open end onto the inclined lower branch and insert at least 50 mm. Release and move over 45 mm away. The free cup must hang under gravity with at least 0.1 N of branch support for five continuous seconds. The weighted rack can move up to 20 mm. Use Hold to advance time.
* In `pan_to_stove`, one hand lifts a lightweight pan over 50 mm with an upright grip at the side. Center the pan within 15 mm of the burner and 6° of level above the stove. The underside must bear on the stovetop after release for 350 ms.
* In `insert_pipette`, lift the barrel 35 mm from its fork with the thumb, index and middle fingers for 150 ms. Correct the 25° bend until the tip is within 6° of vertical, center it within 8 mm above the tube, then insert to 50 ± 5 mm for 300 ms. Maintain the three contacts and avoid the walls.
* In `power_drill`, lift the tool 45 mm. Point the bit down within 6°, center it over the red mark within 9 mm and hover at 50 ± 7 mm for 300 ms. Set it back upright within 15 mm of its initial position. Open and move over 50 mm away. Both tasks rotate around the starting grip center, leave the tool free to slip and reject tool contact above 0.1 N on the target.

Run `node playground/hand/check-revo-adaptations.mjs` to replay positive controls, challenge the judge with invalid maneuvers and validate the per-interface prompts. These scripted checks do not measure agent success.
