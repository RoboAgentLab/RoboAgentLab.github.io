# RoboUI browser checks

## Timed Waypoints and the LIBERO collections

Run `node scripts/roboui_qa/timed_checks.mjs` from the repository root with Node 24 or later.
This checks a queued lift, a deliberately missed grasp and a live edit, then
advances every supported single-arm scene. The motion checks test whether the
controller and environment work together. Only an agent operating the panel
can produce an agent trial.

LIBERO-PRO, BOSS and LangGap share the LIBERO controller. Each scene keeps
its own goal, robot state and object layout. The variant ID combines the
collection prefix with the first 14 hexadecimal digits of the task-definition
hash, excluding language. The full digest is stored in the task catalog.
These fixed resets support interactive practice. Applying the original
benchmark protocol would also require its trial distribution and budgets.

With the corresponding offline native exports, set `base` to the original
LIBERO trace directory and `variants` to the directory containing
`libero-pro`, `boss`, `langgap` and `assets`. Each collection needs
`results`, `snaps`, `pack`, `idle`, `wasm` and `traces`. For LangGap
resets with a cached first control step, supply `initial` and `patched` too.
Trace and fixture files are kept outside the public build.

```sh
node scripts/check_roboui_libero.mjs "$base"
node scripts/check_roboui_libero.mjs "$variants" --variants
```

The comparison loads each committed scene in a fresh WebAssembly instance.
It checks joint positions, end-effector positions, control signals and goal
decisions against native traces. Separate goal fixtures exercise positive
and negative states. LangGap also checks nonzero actions after a reset for
the scenes that require robosuite's cached first controller update.

To rebuild the variants in isolation, use the exporter with Python and NumPy.
Point `scratch` at an empty directory. Only the manifests and shared LIBERO
resources are needed from the base build.

```sh
mkdir -p "$scratch/packs"
cp playground/mujoco/goals.json "$scratch/"
cp playground/mujoco/packs/index.json playground/mujoco/packs/lib.pack playground/mujoco/packs/lib-set-*.pack "$scratch/packs/"
python scripts/export_roboui_variants.py "$variants" --out "$scratch"
```

## robosuite 1.5.2 on Panda

Use the upstream checkout at `5ce6643`, MuJoCo 3.9.0, NumPy and Pillow in an isolated Python environment. Run these commands from the repository root. All generated traces stay outside the site.

```sh
qa=$(mktemp -d)
export PYTHONPATH="$PWD/scripts:$PYTHONPATH"
python scripts/export_roboui_robosuite.py --snapshots "$qa/models" --traces "$qa/traces" --out "$qa/packed"
python scripts/roboui_qa/robosuite_checks.py --traces "$qa/traces"
node scripts/check_roboui_robosuite.mjs "$qa/traces"
```

The Node check runs the committed browser packs against continuous controller traces and separate positive and negative fixtures. The fixtures set poses to test boundary conditions. They never count as successful rollouts.

Build the site in the usual site environment. Serve a separate test directory on loopback and open [the browser check](http://127.0.0.1:18747/browser_trials.html).

```sh
python scripts/build.py
mkdir "$qa/web"
ln -s "$PWD/_build/site/blog/roboui/play" "$qa/web/play"
cp scripts/roboui_qa/browser_trials.html scripts/roboui_qa/robosuite_waypoints.json "$qa/web/"
python -m http.server 18747 --bind 127.0.0.1 --directory "$qa/web"
```

The page exercises translation, rotation, grip, both cameras, reset and an empty submission. It then sends fixed actions to the sandbox over the production message channel. These are deterministic practice trials at the exported reset. No model or autonomous agent produces the actions.

Use **Download native commands** to save the results. The playground's **Export JSON** also works for an individual attempt. Back in the robosuite environment, run

```sh
PYTHONPATH="$PWD/scripts:$PYTHONPATH" python scripts/roboui_qa/robosuite_checks.py --replay ~/Downloads/robosuite-trials.json
```

The replay feeds each native 7D control to a fresh upstream environment in the same order. It checks the step count, records the first hit, compares final success to the browser score and exits with a failure on disagreement. Contact trajectories can diverge across platforms. Practice allows extended episodes with `ignore_done=True`. In particular, the full four-object sorting example exceeds 1,000 control steps. Practice scores should not be reported as benchmark results.

## robosuite Task Zoo

Install the upstream Task Zoo package from [74eab7f](https://github.com/ARISE-Initiative/robosuite-task-zoo/tree/74eab7f88214c21ca1ae8617c2b2f8d19718a9ed) with robosuite 1.4.1, MuJoCo 3.1.6, NumPy and Pillow. Use a separate environment from the robosuite 1.5.2 check. The Panda uses the supported OSC_POSE controller with a 20 Hz policy rate and seed 0.

```sh
qa=$(mktemp -d)
export PYTHONPATH="$PWD/scripts:$PYTHONPATH"
python scripts/export_roboui_zoo.py --snapshots "$qa/models" --traces "$qa/traces" --out "$qa/packed"
python scripts/roboui_qa/zoo_checks.py --traces "$qa/traces"
node scripts/check_roboui_zoo.mjs "$qa/traces"
```

The browser uses MuJoCo 3.3.8. The short traces check time as well as arm and object state. Four kitchen variants open a drawer during the first external command, so that command covers six control intervals. The kitchen fixtures check switch history separately from the final position.

Use the same loopback server setup as above, also copying `zoo_waypoints.json`. Open [the Task Zoo check](http://127.0.0.1:18747/browser_trials.html?family=zoo), download its output, then run

```sh
PYTHONPATH="$PWD/scripts:$PYTHONPATH" python scripts/roboui_qa/zoo_checks.py --replay ~/Downloads/zoo-trials.json
```

Each trial replays the entire sequence of native actions. A contact can begin at a different step under a different engine. The default check flags differences in success, reward, first hit or duration. At the reference reset the hammer clears the drawer threshold at step 453 in Python and 455 in WASM, within the same push. The strict comparison reports that difference. Pass `--timing command` to additionally compare outcomes at the GUI command level. This still checks the final goal, the final native reward, the first successful GUI command and the total simulated time.

A switch can finish a kitchen task on a step whose reward is still zero. The upstream environment computes the reward before updating the switch. It computes task success afterwards. The browser scores the success predicate and records the last raw reward in the export.

The tool task scores contact and proximity of the cube and pot. Its demonstration picks up the cube directly. No tool-use claim is implied.

## gym-hil 0.1.14

Use gym-hil 0.1.14 with MuJoCo 3.8.1, NumPy and Pillow. Play uses the pinned MuJoCo 3.9.0 WASM engine. The two four-channel wrappers use XYZ increments and a Robotiq gripper command. The Base variants use the same scenes and do not add tasks.

```sh
qa=$(mktemp -d)
export PYTHONPATH="$PWD/scripts:$PYTHONPATH"
python scripts/export_roboui_hil.py --snapshots "$qa/models" --traces "$qa/traces" --out "$qa/packed"
python scripts/roboui_qa/hil_checks.py --fixtures "$qa/traces"
node scripts/check_roboui_hil.mjs "$qa/traces"
```

Copy `hil_waypoints.json` alongside the test page in the loopback setup above. Open [the gym-hil check](http://127.0.0.1:18747/browser_trials.html?family=hil), download the commands and run the following check. The same check accepts a single exported Play attempt with at least one move.

```sh
python scripts/roboui_qa/hil_checks.py --replay ~/Downloads/hil-trials.json
```

The replay uses the registered wrapper through its 100th control step. Any remaining actions continue on the same state below TimeLimit for practice. The export keeps `pastTimeLimit` and `withinLimitSuccess` separate. The five-box example exceeds the original budget. This check uses the upstream sparse reward and verifies the gripper penalty separately.

## SO101-Nexus 0.12.1

Use so101-nexus 0.12.1, Gymnasium, MuJoCo 3.17.0, NumPy and Pillow.
The six tasks use the default joint position controller and seed 0. GUI
waypoints become five arm positions and one moving-jaw position. The
browser samples the v2 table-support test at every physics substep.

```sh
qa=$(mktemp -d)
export PYTHONPATH="$PWD/scripts:$PYTHONPATH"
python scripts/export_roboui_nexus.py --snapshots "$qa/models" --traces "$qa/traces" --out "$qa/packed"
```

Copy `nexus_waypoints.json` alongside the test page in the loopback setup
above. Open [the SO-101 check](http://127.0.0.1:18747/browser_trials.html?family=nexus)
and download the six attempts. Compare the motion traces and replay the
exported joint targets in both engines.

```sh
node scripts/check_roboui_nexus.mjs "$qa/traces" ~/Downloads/nexus-trials.json
python scripts/roboui_qa/nexus_checks.py --replay ~/Downloads/nexus-trials.json
```

Both checks require the same first success step for these trajectories.
On other releases, numerical contact differences can move the first
successful step. For example in PickAndPlace-v1, releasing at a TCP height
of 26 mm instead of 20 mm produced a 271 vs 272 step result on WASM vs
macOS. The static speed limit stays at the upstream value in both.

## CompoSuite

Use [CompoSuite at 1fa36f6](https://github.com/Lifelong-ML/CompoSuite/tree/1fa36f67f31aeccc9ef75748bfc797960e044a86), robosuite 1.4.1, MuJoCo 3.2.3, NumPy and Pillow with Python 3.11.
The exporter selects the suite's `osc_pose` controller and sparse rewards
for all four arms. A policy action has three translations, three rotations
and a signed gripper command. The suite's default joint position controller
has eight channels, so replays recorded in that mode require a separate
profile. The checked-in browser runtime for this suite uses MuJoCo 3.3.8.

```sh
qa=$(mktemp -d)
export PYTHONPATH="$PWD/scripts:/path/to/CompoSuite:$PYTHONPATH"
python scripts/export_roboui_compo.py --snapshots "$qa/models" --traces "$qa/traces" --out "$qa/packed"
python scripts/roboui_qa/compo_checks.py --fixtures "$qa/models" --out "$qa/fixtures.json"
node scripts/roboui_qa/compo_compare.mjs "$qa/traces" "$qa/fixtures.json" > "$qa/compare.json"
```

This compares the 256 checked-in scenes with reference motion sequences.
The separate predicate tests check placement, height, distance and hand
position at the boundaries used by the upstream code. Never use these
synthetic states as demonstrations.

Copy `compo_waypoints.json` alongside the loopback test page and open
[the CompoSuite trials](http://127.0.0.1:18747/browser_trials.html?family=compo)
to exercise one unobstructed box task for each robot and objective.
Download the 16 attempts, then replay the seven-channel commands in Python.

```sh
python scripts/roboui_qa/compo_checks.py --replay ~/Downloads/compo-trials.json --out "$qa/replay.json"
```

The page freezes on the first upstream success and flags steps beyond
500 as extended practice. Push stops early if the object rises too far.
The default Python replay respects the step limit. Use `--practice` only
to check an extended attempt. Compare first-success times independently,
since contact can shift by one or more steps across runtime versions.

## ALOHA Sim

Pin [aloha_sim at bacf7cb](https://github.com/google-deepmind/aloha_sim/tree/bacf7cb6af81f7666e65c85f5710fe5b4340ee2c)
in both environments. Use dm-control 1.0.50 and MuJoCo 3.17.0 for the
19 original layouts. DesktopWrapHeadphone uses dm-control 1.0.53 and MuJoCo
4.1.0 for cable shear and plasticity. Set `PY317` and `PY410` to the
corresponding Python interpreters and `qa` to an empty scratch directory.
The two exports write different task IDs to the same fixtures directory.
The second export packs them together.

```sh
"$PY317" scripts/export_roboui_aloha.py "$qa"
"$PY410" scripts/export_roboui_aloha.py "$qa"
"$PY317" scripts/check_roboui_aloha_predicates.py "$qa/fixtures"
"$PY410" scripts/check_roboui_aloha_predicates.py "$qa/fixtures"
node scripts/check_roboui_aloha.mjs "$qa/fixtures" --emit-actions
"$PY317" scripts/export_roboui_aloha.py "$qa" --paired
node scripts/check_roboui_aloha.mjs "$qa/fixtures"
ROBOUI_QA_PREFIXES=aloha node scripts/roboui_qa/timed_checks.mjs
```

The offline harness checks the checked-in browser packs against fresh native
fixtures. It replays both arms' 14 follower commands for DrawerOpen and
LaptopClose. The other 18 tasks have state-based reward checks. Those states
are synthetic and never enter the simulation or the agent results.

For the cable, restoring position and velocity alone loses material history.
The independent action check restores each native integration checkpoint,
including the plastic state, and compares contacts, pose, velocity and reward
after a 20 ms control interval. Continuous replay runs without re-anchoring.
It checks both grippers, the rigid bodies, reward, and the world position of
each cable vertex within one third of its radius. It also reports twist and
contact differences. A successful parity check does not establish a solved
episode or identical contact trajectories.
