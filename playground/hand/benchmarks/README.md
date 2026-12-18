# RoboUI hand environments

The site serves precompiled models for MuJoCo 3.17.0 (Bench2Dex, MyoSuite, RoboPianist, Shadow Hand and Adroit) and 3.4.0 (DexJoCo). Run `node playground/hand/benchmarks/check.mjs` from the repository root with Node 22+ to compare WASM with recorded Python trajectories. No Python packages are needed to open the playground. Runtime data and license texts are under `web/blog/roboui/hand/`.

## Task boundaries

- Shadow Hand and Adroit use the original MuJoCo dynamics, per-task action limits, frame skip, time limit and success tests from Gymnasium-Robotics. Each GUI reset restores one seed-0 initial condition. The interface specifies finger and base position targets in degrees or mm and holds them for the selected number of environment steps. Contact readings come from the MuJoCo touch sensors. Each attempt stops at the first success, time limit or manual finish. The interface reports a binary outcome, not the Gym return or a multi-seed evaluation.
- Bench2Dex 79 is a MuJoCo adaptation. Two Revo 3 hands with movable mounts replace the Isaac Lab hands and arms. The key spacing and dimensions are measured from the piano USD, with the 0.65 scene scale. The key springs, collision shapes and actuators are local. The hands may be operated independently or together. Curves control finger joints and wrist commands move the mounts. Forces come from simulated contacts. The two melody cursors use the original key IDs and press and release conditions. The site checks the final dwell separately.
- Collision meshes remain separate from display meshes. Display meshes are decimated, quantized and rendered in Three.js. The fixed-base tasks expose only supported axes. The GUI and camera do not participate in scoring.

## Rebuild the Gymnasium and piano models

Use Python 3.11 and define `TOOLS` as the absolute path to this directory. Run the following in a scratch directory. The exporter writes assets and parity fixtures into the checkout.

```sh
python -m pip install mujoco==3.17.0 gymnasium==1.4.0 numpy==2.4.6 scipy==1.17.1 fast-simplification==0.2.0 usd-core==26.11 pettingzoo Pillow huggingface_hub
git clone https://github.com/Farama-Foundation/Gymnasium-Robotics.git gym
git -C gym checkout 600a0b425b5a8df64927c88feb9f8b36d9bfeeb6
git clone https://github.com/Bench2Dex/Bench2Dex.git b2d
git -C b2d checkout 1ef5581a0559526c87e923b4f7e1751840c57d94
export PYTHONPATH="$PWD/gym:$PWD/b2d:$PYTHONPATH"
python "$TOOLS/export.py" --gym
PIANO=Objects/325_digital_piano/01_digital_piano/01
hf download Bench2Dex/Assets --type dataset --revision bf65215f844d1fca30750e4cc70d7266650abf0a \
  --include "$PIANO/configuration/*.usd" --include "$PIANO/digital_piano.usd" --local-dir assets
python "$TOOLS/export.py" --piano-usd "assets/$PIANO/digital_piano.usd"
node "$TOOLS/check.mjs"
```

## Independent checks of downloaded JSON

```sh
python "$TOOLS/verify_gym.py" gym-run.json
python "$TOOLS/verify_melody.py" piano-run.json
```

The first script replays the recorded targets in the Python environment and reports the largest sampled coordinate error. The second feeds every measured key sample into the upstream evaluator and checks its progress against the browser log. It verifies the melody rule only. The web adaptation does not reproduce the full Isaac Lab protocol.

## DexJoCo 1.1

The six single-arm and five dual-arm tasks start from episode 0 of the `rand_obj` split. The browser loads a MuJoCo 3.4.0 kernel only for this suite. The camera, lighting, annotations and display meshes are local. The model retains the task's native control and physics timestep, collisions, object arrangement, horizon and goal tests. The browser stops at success, failure, timeout or manual finish. A fixed reset measures one configuration. Report it separately from randomized benchmark results.

The interface exposes joint angles in degrees and wrist targets in mm and degrees relative to the initial frame. The controller interpolates each target for the first 65% of the selected duration and holds it for the rest. The logged native actions contain the absolute mocap position in metres, quaternion in wxyz order and 16 finger targets in radians per arm, right before left. The touch panel displays simulated contacts in the distal link frame. Same-hand contacts are omitted. These observations are optional GUI feedback.

### Alternate controls

The [Dex RUA](https://github.com/Liang-ZX/SkyDive-RUA-DexJoCo) layout uses world or tool coordinates, a four-camera view, finger trims and grasp presets. The [RUA Cockpit](https://github.com/FBddcz/Embodied-RUA-Skydive) layout uses one hand at a time and measured wrist positions. Take control and Enable are local to the tab. Both panels send bounded actions to the same browser worker. They use target interpolation for a chosen number of simulator steps per command. The browser does not reproduce asynchronous server timing or connect to hardware.

Use `wrist=dexrua` or `wrist=cockpit` with `suite=dexjoco`. Changing the interface in an open trial preserves the physics state and step count. Switching to another task starts a new trial. Exported actions record the active panel. A trial that switches panels should be evaluated separately from a single-interface trial.

Run `node playground/hand/benchmarks/check-decks.mjs` to exercise the task controls, hand selection, coordinate transforms, actuator order, camera mounts and localized prompts. The script tests interface behavior and does not assign task scores.

### Rebuild the browser kernel

Use CMake 3.29.6, Ninja, Git and Emscripten 4.0.20 in an initialized emsdk shell.

```sh
git clone https://github.com/google-deepmind/mujoco.git mj340
git -C mj340 checkout e55fff5dea6f1d5dd7963ca52eecc41d05ad0922
bash "$TOOLS/build-dex.sh" mj340 wasm340
```

CMake obtains the pinned dependencies. For offline builds, pass `-DFETCHCONTENT_SOURCE_DIR_<NAME>=...` arguments after the build directory. Apply the MuJoCo Emscripten patch to the supplied libccd source in that case.

### Export data and compare the controllers

Use a separate environment. The scripts import the task modules directly and only read the required Parquet columns. The commands below describe the website exporter dependencies. Follow the upstream project for a full training environment.

```sh
python3.11 -m venv dex-venv
. dex-venv/bin/activate
python -m pip install mujoco==3.4.0 dm-robotics-transformations==0.10.0 gymnasium==1.4.0 numpy==2.4.6 scipy==1.17.1 fast-simplification==0.2.0 pyarrow==26.0.1 Pillow==13.0.0 huggingface_hub
git clone https://github.com/brave-eai/dexjoco.git dexjoco
git -C dexjoco checkout b7ed939d594ab9e0c128315ba0a1076604e3684e
export PYTHONPATH="$PWD/dexjoco/dexjoco1/src:$PYTHONPATH"
hf download DexJoCo/DexJoCo-Datasets-v1.1 --type dataset --revision 077bbed4a3c9807ae88dad06842b7989533ab2bc --include 'rand_obj/*/data/chunk-000/file-000.parquet' --include 'rand_obj/*/replay_initial_values.jsonl' --local-dir episodes
python "$TOOLS/export_dex.py" episodes
node "$TOOLS/check-dex.mjs"
python "$TOOLS/dexdata.py" episodes --dump dx340
node "$TOOLS/dex-replay.mjs" dx340
python "$TOOLS/verify_dex.py" episodes downloaded-run.json
```

`check-dex.mjs` needs only the shipped assets. The dataset check sends each original trajectory through the same browser solver as the UI, with up to 60 additional hold steps. It compares early joint coordinates and final success, and reports the first successful step on both platforms. Floating-point differences in contacts can change the trajectory and the step at which a task finishes. The final command checks one exported GUI run against the upstream Python environment. Demonstration actions stay outside the web application.

## RoboPianist

RoboPianist 1.0.10 supplies eight built-in debug pieces. There are also
two one-hand configurations of its Rousseau Twinkle excerpt. These use
the original one-hand class and retain the whole target part. They
disable the two-hand colour cues. All start at seed 0. The dual-hand
scene stays dual even for a one-hand scale. The PIG repertoire is omitted.

The underlying Shadow Hand has 22 actuators per hand. The final action
value controls sustain. A 50 ms tick advances ten native physics steps.
Piano Desk sends fixed finger gestures and joint increments. Joint
targets sends all staged actuator values together. Tap adds two release
ticks. Between commands, time pauses. Neither panel actuates the keys.
The optional load in newtons sums the normal forces between each distal
link and keys. Finger labels estimate lateral alignment.

The native MidiEvaluationWrapper calculates precision, recall and F1 for
each frame and then averages the frames. Empty prediction and empty
target earn 1 together, so a silent prelude can contribute substantially.
Note and sustain metrics stay separate. A stopped take has no final
score. Save JSON exports the executed controls, per-frame detections,
and any UI switches. Use the same piece and configuration for comparisons.

To regenerate, set TOOLS to this directory and use a separate Python
3.11 environment. The exporter reads score targets and never opens an
audio device.

```sh
python -m pip install --no-deps robopianist==1.0.10
python -m pip install mujoco==3.17.0 dm-control==1.0.50 dm-env-wrappers==0.0.13 mujoco-utils==0.0.6 pretty-midi==0.2.11.post0 note-seq==0.0.5 scikit-learn==1.9.1 imageio==2.38.2 pillow==13.0.0 fast-simplification==0.2.0 setuptools==81.0.0
python "$TOOLS/export_recital.py"
node "$TOOLS/check-recital.mjs"
```

The check compares every activation, pedal state, termination tick,
pose samples and all six final metrics with the Python environment.
It also checks the two panels, ten configurations, both feedback modes,
English and Chinese prompts, and physical press and release of each finger.
These deterministic test actions are excluded from agent results.

## MyoSuite

The browser loads one seed-0 reset of each of 24 MyoSuite 3.1.0 tasks.
KeyTurn, ObjHold, PenTwirl, Pose, Reach and Reorient use a right MyoHand
with 23 joint coordinates and 39 muscle inputs. Randomized configurations
keep the same sampled model and goal on every reset. The score belongs
to this initial condition.

Muscle groups assigns opposing normalized inputs to selected muscles.
The individual editor can also set every one of the 39 inputs independently.
Switching editors keeps the current vector. Apply advances the displayed
number of control frames unless the environment stops earlier. MyoSuite’s
sigmoid maps zero input to a small positive excitation. In the ten object
tasks, the contact option reads the normal forces between the object
and each digit. The other tasks expose vision only.

Green frames track the native solved flag. A later frame can lose it.
The JSON records the first hit, count, step rewards and both stop flags.
A manual finish before a native stop or frame limit keeps the trace
marked incomplete. Finger targets, the pose ghost and the direction
arrows are visual guides. The reference object for alignment is drawn
at the target center while the solver keeps its original position.

Use a separate Python 3.11 environment to rebuild and replay the exports.
Check that the loaded MuJoCo library and Python bindings both report 3.17.0.

```sh
TOOLS=playground/hand/benchmarks
python -m pip install myosuite==3.1.0 myo-sim==0.2.5 mjviser==0.0.14 gymnasium==1.2.3 mujoco==3.17.0 numpy==2.4.6 scipy==1.17.1 fast-simplification==0.2.0
python "$TOOLS/export_myo.py"
node "$TOOLS/check-myo.mjs"
python "$TOOLS/verify_myo.py" myo-*.json
```

The exporter checks the contact shapes, body properties and tendon paths
before omitting visual meshes from the solver. It stores the reduced bone
meshes separately and uses a shared excitation table for slider values.
The tests compare a full seeded rollout and a shorter positive trajectory
for each configuration. The latter use scripted actions at the same 0.01
resolution as the sliders. The fixture directory stays outside the website.

Solved, terminated and truncated must match on every frame. The absolute
tolerance for the stress rollout is 0.0001 for pose and rewards, or 0.0005
for KeyTurn where finger contact can amplify floating point differences.
The positive checks use 0.0001 for all tasks. The optional force comparison
when replaying a download allows 0.1 N. A reported difference needs review
before using the browser trace as evidence of a native result.
