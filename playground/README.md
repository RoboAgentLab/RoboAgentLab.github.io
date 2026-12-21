# RoboUI browser playground

[Open the simulator](https://roboagentlab.github.io/blog/roboui/play/) · [Read the article](https://roboagentlab.github.io/blog/roboui/) · [Test matrix](https://roboagentlab.github.io/blog/roboui/play/cases.csv)

The visitor's browser runs MuJoCo in WebAssembly. The two-arm [robo-panda](https://github.com/vegetabledogzy/robo-panda) workcell retains its 48 practice tasks, layouts and scoring rules. Single-arm workcells load upstream MuJoCo models, a reset snapshot and the goal predicate for a fixed scene. Each task checks the submitted state or records the first successful action, depending on the practice profile. Official benchmark evaluations have their own distributions, horizons and trial counts.

[**RoboUI Hands**](https://roboagentlab.github.io/blog/roboui/hand/) adds Revo 3 MT, Revo 3 MX and Sharpa W01. Its [task definitions, sensor assumptions and reproduction steps](hand/README.md) cover 30 hand cases and a separate ten-probe demonstration. These have their own [CSV](https://roboagentlab.github.io/blog/roboui/hand/cases.csv) and scoring rules.

## Build

Use the [repository build](../README.md#local-preview) first. For changes confined to this playground, run the following from the repository root.

```sh
.venv/bin/python scripts/roboui.py
.venv/bin/python scripts/check_roboui.py
.venv/bin/python -m http.server 8000 --bind 127.0.0.1 --directory _build/site
```

Open `/blog/roboui/play/?task=lift&ui=touch&arm=left&lang=en` in a desktop browser with WebGL 2 and WebAssembly. The application uses ES modules and isolated frames. Serve the build over HTTP for local testing or HTTPS when hosting. The clipboard API needs a secure context. The preview button next to Copy prompt also supports manual copying.

## Implementation

- `web/blog` contains the blog, the interactive article, and the playground shell. The shell loads one physics frame and at most one adapted control panel. It retains the physics frame while switching interfaces or active hands. A task change or a reset starts a fresh practice round.
- `vendor/panda` contains the pinned upstream HTML with its compressed payload stored separately. The build reconstructs and hashes the original before it inserts the integration. The physics frame handles controller targets, cameras, the native clock and scoring. The host never writes a block pose or assigns a task score.
- `layouts` and `adapters` contain browser versions of the controllers. They reuse or reconstruct upstream interfaces with simulation-specific capabilities. Some original controls, including hardware connection and training actions, are unavailable. A planar control, a two-hand queue and a grasping skill expose different capabilities. A listed combination is a test case, not evidence of task completion.
- `common.js` translates panel commands to arm targets. The two-arm driver is in `engine.js`. Single-arm controls and dynamics are in `mujoco/adapter.js` and `mujoco/physics.mjs`. Camera feeds, depth, point clouds and contact displays derive from the running scene. The contact map is a visualization of simulated contacts. Named-object skills read object positions. Group those interfaces separately from screen-only positioning when evaluating agents.
- Both kinds of frame use sandboxed scripts and isolated message channels. Only the parent coordinates the panels. The build disables network connections inside each frame. No server process, robot hardware, model credentials or proprietary operator is bundled. To run an agent, use a separate session that can see and operate the simulator tab.
- The browser stores a rolling history of up to 5,000 submitted attempts in local storage. My attempts shows the latest 100 and exports all retained submissions as JSON. Download a copy before clearing site data. The exported `case_id` joins the result to `cases.csv` using the starting task and interface. Each submission has a unique `attempt_id`. Check `panels` for switches during a trial. A URL opens a new attempt with the recorded task, starting interface, starting hand and language.

For **Lift the tray** with RobiButler, click the top of the selected arm's handle and then the other handle. **Pick both** runs two grasp paths together. One point still gives a single-arm pick. The operator supplies both points. No handle coordinates are read from the object registry.

On **Lift the tray** and **Lift a block**, the exported `liftCheck` records the last 50 Hz sample used by the native referee. Height is in metres relative to the initial height, speed in metres per second and spin in radians per second. `handles` is a contact mask for the two left fingers (bits 0 and 1) and two right fingers (bits 2 and 3) at their assigned handles. `consecutive` counts continuous qualifying samples. The score and original reason come from the upstream judge.

## Maintaining the catalog

### Single-arm scenes

The manifests in `mujoco/packs/index.json` and `mujoco/goals.json` cover Meta-World v3, Gymnasium Robotics Fetch v4, Panda MuJoCo Gym sparse v0, RoboDesk 1.0.0, OGBench 1.2.2 and LIBERO. The parent verifies each download against SHA-256 and passes the engine, family assets and task data to the sandbox. Projects share the runtime. Each family stores shared models once. The browser receives no scripted policies, solution paths or Python.

For a rebuild, use a separate Python 3.11 environment with MuJoCo 3.3.7, metaworld 3.0.0 and gymnasium-robotics 1.4.2. Put checkout `e9881d993234875ee1d55d717176bf7999bdb583` of [Panda MuJoCo Gym](https://github.com/zichunxx/panda_mujoco_gym) on PYTHONPATH. Run from the repository root with Node 22 or newer.

```sh
python scripts/export_roboui_mujoco.py --traces /tmp/roboui-traces
node scripts/check_roboui_dynamics.mjs /tmp/roboui-traces
```

Python exports the post-reset MJCF dependencies and state at seed 42. The differential test replays actions from the upstream Meta-World policies and seven local control fixtures in `scripts/roboui_qa` through MuJoCo WASM. It compares the goal predicate on identical states and the final outcome of each trajectory. Small solver differences can change the first successful step. This test exercises physics and scoring. Test the visible controls separately and keep these checks separate from agent trials.

For [RoboDesk](https://github.com/google-research/robodesk), run the second exporter in an isolated Python 3.11 environment with robodesk 1.0.0, dm_control 1.0.34 and mujoco 3.3.7. Exporting one suite preserves the other suite manifests.

~~~sh
python scripts/export_roboui_desk.py --traces /tmp/roboui-desk
node scripts/check_roboui_dynamics.mjs /tmp/roboui-traces /tmp/roboui-desk
~~~

RoboDesk uses the original success mode with action repeat 1. A successful native step stays recorded through submission. The driver solves positional IK on six hinges, applies the wrist and finger commands, and compensates for gravity at each substep. In Skydive and Skydive Touch, J7 turns the wrist. The close-up camera follows the hand. The offline checks separate physically driven trajectories from synthetic states used solely to test both sides of each predicate. No fixtures ship in the browser.

### OGBench

Use [OGBench](https://github.com/seohongpark/ogbench) 1.2.2 and MuJoCo 3.3.7 in a separate Python 3.11 environment. The exporter selects the 50 single-task state registrations in Cube, Puzzle and Scene, all with seed 42. Pixel observations and alternative rewards do not add new goals.

~~~sh
python scripts/export_roboui_ogbench.py --traces /tmp/roboui-og
node scripts/check_roboui_ogbench.mjs /tmp/roboui-og
~~~

The WASM driver commands the UR5e and 2F-85 through joint actuators. Colored cube outlines and target rings are RGB annotations, excluded from depth picking. The first successful pre-action check ends the scene. Browser practice omits the Gym time limit. The regression test replays physical waypoint targets with position feedback within the registered horizons. It compares the button states and termination step, and checks the predicate separately on reference states. These scripted trials do not measure agent performance.

### LIBERO

Use the [upstream checkout](https://github.com/Lifelong-Robot-Learning/LIBERO/tree/8f1084e3132a39270c3a13ebe37270a43ece2a01) with robosuite 1.4.0, MuJoCo 3.2.3, Pillow and the matching LIBERO configuration. The five suites share one canonical reset per BDDL definition (seed 42). Practice scores apply to that reset only. This does not reproduce a distribution of benchmark evaluation trials.

~~~sh
python scripts/export_roboui_libero.py --snapshots /tmp/lib-scenes --traces /tmp/lib-traces
PYTHONPATH="scripts:$PYTHONPATH" python scripts/roboui_qa/libero_checks.py --snapshots /tmp/lib-scenes --traces /tmp/lib-traces
node scripts/check_roboui_libero.mjs /tmp/lib-traces
~~~

Only the packaged scenes and metadata belong in the site. Local snapshots reference the exporting machine's asset paths. The exporter shares identical resources across task subsets, preserves mesh geometry and uses display textures up to 512 pixels. The sandbox compiles the scene with a 64 MiB dynamic arena and treats engine warnings as errors. The Panda receives 20 Hz actions through the 6D pose controller, including the signed gripper command. Each action advances 25 physics steps. Scoring uses the conjunction of the BDDL predicates on the same step, then stops motion.

The test suite compares arm motion, actuator controls and object state against native trajectories. It also evaluates positive and negative static fixtures separately. Those fixtures are never shipped as solutions. To compare a manual run, use the normalized actions in the downloaded attempt, in order, on the same native reset.

### Two-arm scenes and controls

Keep `tasks.json` aligned with the runtime task picker. The static launcher and CSV use these IDs. Add panel names, source repositories and bilingual instructions to `web/blog/roboui/play/controls.js`. Keep a source revision and file hashes in `sources.json`, and include the corresponding notices in [credits.txt](../web/blog/roboui/credits.txt). Upstream components retain their respective licenses.

For a smoke test, launch Lift a block, submit without input and check for 0/100. Retry with MOSS × Jev and the left arm. Pick CUBE_1, wait for the lift, switch to Skydive Touch to inspect the grasp and submit without releasing. Verify that the judge returns 100/100 and the JSON includes the interfaces in order. This checks the workcell and interface handoff. For a single-interface comparison, keep one UI selected for the whole round and record the agent separately.


## CompoSuite

[Try the Panda push task](https://roboagentlab.github.io/blog/roboui/play/?task=compo-panda-box-none-push&ui=sky&lang=en).
CompoSuite combines four arms, four objects, four obstacle settings and
four goals. A fixed reset uses seed 0 with the suite's OSC_POSE controller
and Rethink gripper. The page shares models across tasks and loads only
the assets for the current combination. See the [comparison and replay
instructions](../scripts/roboui_qa/README.md#composuite).

## Fixed LIBERO scenes

The suite picker keeps [LIBERO-CF](https://github.com/yuffish/VLA-CF), [LIBERO-10-R](https://github.com/NVlabs/Libero-10-r) and [LIBERO-Occ](https://github.com/litsh/Libero-Occ) separate from base LIBERO. The definition digest omits the language field so paraphrases of one goal in one layout share an entry. [LIBERO-X](https://github.com/meituan/LIBERO-X) includes four levels of scene variations. [LIBERO-OOD](https://github.com/QuanyiLi/pi0-text-latent/tree/587a6cbf64f16c7b87fa5805dc0ed934192239a4/third_party/modified_libero) and [RoboHarness SOMA](https://github.com/LZY-1021/RoboHarness/tree/28a94deba23f1777295cf5176a4ab30269f478d7/libero-modified) retain their own layouts, instructions and predicates. SOMA uses the modified task definitions with a LIBERO-PRO backend and the additional red bowl object. These are fixed-start manipulation exercises. They do not reproduce a full agent harness, a suite's reset distribution or its published scores.

CF, Occ, X and SOMA share one upstream initial state per task across all interfaces. A nonzero `resetIndex` identifies an alternate published starting state when an earlier one failed validation. Older CF and Occ entries without this field use index zero. Seeded OOD and 10-R scenes use the environment reset. 10-R checks object-to-object contact where the task requires it. The supported set requires an initially false goal, a stable idle scene, and matching native and browser controls and predicates. The positive and negative predicate fixtures are separate from the action traces. They do not demonstrate that a policy can solve the task.

To refresh these suites from paired native and WebAssembly fixtures, run the following from the repository root. The fixture folder contains the upstream traces and offline positive and negative goal tests. Only the model, initial controller state, predicate configuration and display resources ship to the browser.

```sh
python scripts/export_roboui_variants.py "$FIXTURES" --works libero-cf libero-10-r libero-occ libero-x libero-ood libero-roboharness
node scripts/check_roboui_libero.mjs "$FIXTURES" --suites lcf l10r locc lx lood soma
```

### Layouts, explicit placement goals and static perturbations

[LIBERO-Plus](https://github.com/sylvestf/LIBERO-plus) uses the Objects Layout
variants of Object and Spatial, with five settling steps from initial state 0. In
[LIBERO-PeRM](https://github.com/tasl-lab/LIBERO-PeRM) the player sees an
explicit goal for a seed-0 reset. For instance, “put a drink on my plate”
can become “put the orange juice on the red plate.” Only the placement and
drawer predicates count here. Each PeRM reset starts after ten settling steps
with the gripper open. Preference prediction needs a separate test.

[LIBERO-Pro2.0](https://github.com/LIBERO-Pro-Team/LIBERO-Pro2.0) uses static
cases S01–S12. The browser restores the state after the ten settling actions
with perturbation seed 142. This includes the gripper command, the physics
timestep and the per-case material and dynamics edits. Each controller action
advances 50 ms. The site reports a practice outcome for one fixed start.
The benchmark's moving disturbances and aggregate score are outside this mode.

[LIBERO-VPro](https://github.com/huiqiongli/LIBERO-VPro-Dataset) contributes
two kinds of changes to the physical scene. D1 adds a distractor and settles
the scene for 18 controls. D4 changes the target shape. All interfaces use
the same saved start for each case. The reset index identifies the first
of the ten released starts with an in-bounds scene, a stable idle trace and
matching native and browser controls. One start per case lets you compare
interfaces. It does not reproduce the ten-trial benchmark score.

The variant exporter expects an offline snapshot, a native trace, and
separate success and failure fixtures for each definition. The trajectory
test compares the wrist, joints, actuators and objects against the native
trajectory. Check the extra nonzero first-action trace on saved resets too.

```sh
python scripts/export_roboui_variants.py "$FIXTURES" --works libero-plus libero-perm libero-pro2-0 libero-vpro
node scripts/check_roboui_libero.mjs "$FIXTURES" --suites lplus perm pro2 vpro
```

### LIBERO-GeoMotion

The [upstream release](https://huggingface.co/datasets/uooon/LIBERO-GeoMotion/tree/6b294c88140ce0a3490b0493c59d62bea0d6e76a)
defines 36 tasks in nine families. Each interface starts with seed 0 and
the same first saved state. The Panda controller runs at 20 Hz in MuJoCo
3.7.0 with 25 physics steps per command. A single click can issue several
commands. An attempt ends at the first success or after 4,000 commands.

The judge follows the path as well as the final pose. Depending on the
task, it tracks passage through a gate, sliding without lifting, nearby
objects and drawer closure. The released object must rest on the required
support and meet the remaining conditions for 0.5 seconds of simulated
time. Reading sensors or switching cameras does not advance the clock.

To check the browser implementation, install the simulator from the linked
release in a separate environment with robosuite 1.4.1 and MuJoCo 3.7.0.
Keep its reference data available. Run these commands from the site root.

```sh
python scripts/export_roboui_geomotion.py --out /tmp/geo-scenes --fixtures /tmp/geo-traces
node scripts/check_roboui_geomotion.mjs /tmp/geo-traces --limits
```

The checker compares the site's packs with native motion traces, exercises
the success predicates on controlled states, and tests the time limit in
every scene. It also replays the six upstream action sequences from reset
and checks the first successful step. The reference trajectories stay
outside the website. These checks measure simulator agreement. They do
not measure a policy's success rate.

### Gym Low Cost Robot

With gym-lowcostrobot at a1a2286 on the Python path, Gymnasium 1.4.0,
NumPy 2.4.6 and MuJoCo 3.17.0, run
    python scripts/export_roboui_lowcost.py --traces /tmp/lowcost-reference
    node scripts/check_roboui_lowcost.mjs /tmp/lowcost-reference

The browser and Python use the same MuJoCo release. A GUI target produces a
series of bounded EE actions. Each control step advances 20 physics steps.
The four tasks use the upstream distance tests on the post-step body or site
sample. The stack test uses a 5 cm tolerance around a point 3 cm above the red
cube. It can pass while the gripper is still holding the blue cube. Results
after 50 control steps are extended practice. LiftCube and PushCubeLoop have
no terminal success signal and are excluded from the binary comparison.

### Contact Harness

Use NTUMARS/Contact-Harness at `5827438` in a scratch Python environment.
Install its `contact4/requirements-sim.txt` with MuJoCo 2.3.2 and robosuite
1.4.0. From the site root, with CONTACT4 pointing at that contact4 directory, run

```sh
PYTHONPATH="$CONTACT4" python scripts/export_roboui_contact4.py /tmp/contact-reference
node scripts/check_roboui_contact4.mjs /tmp/contact-reference
```

Stack, Place, Pivot and Wipe use seed 0 and the Cartesian impedance
controller at 2 ms per tick. The UI chooses bounded waypoint durations
and gripper targets. The simulator advances while a command or stability
check runs. It is paused between inputs. This practice mode omits the
upstream network loop and its real-time constraints.

Stack and Place require a 10 s stable placement. Pivot requires the
upright box at the wall with 2 s free of arm force. The auxiliary
force-limited result is distinct from ordinary completion. Wipe tracks
all 100 markers at contact. The checks compare command traces and both
passing and failing states with the reference simulator. Placement
fixtures start from known states to isolate the judge. They do not
measure policy performance.

### RoboPal

Use a scratch checkout of NoneJou072/robopal at df5a503 with MuJoCo 3.1.6.
The upstream model builder writes robot.xml inside its asset tree. Install
that checkout in a separate Python environment and run from the site root.

```sh
python scripts/export_roboui_robopal.py --traces /tmp/robopal-reference
node scripts/check_roboui_robopal.mjs /tmp/robopal-reference
```

The browser integrates Cartesian velocity targets, solves inverse kinematics
and applies the joint impedance controller. The tests compare post-step
states, controls and success flags for all five single-arm tasks. A composite
task requires all its native flags on the same step. The original 50 steps
count toward the reference budget. Further steps are extended practice.
