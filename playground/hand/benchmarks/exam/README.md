# DexHand for RoboUI Hands

[DexHandExam](https://www.embodied-first-exam.ai/suite/dexhand/) ships a fixed i00 scene
for each of 30 task families. The browser uses the
[privileged environment implementations at revision 258a77cb](https://github.com/mll-lab-nu/embodied-first-exam/tree/258a77cb323f930890cb553e6356f80cb6e6250b/tasks/dexhand).
Both Sharpa Wave and Wuji Hand 2.2 are selectable. The separate RevoBench adaptations use a
different simulator build and evaluation protocol.

## Running a task

Serve the built Pages site on localhost or over HTTPS. Open
`/blog/roboui/hand/?suite=dexhand&robot=sharpa&task=essential_cube_layer&wrist=keys&mode=touch&lang=en`.
Switching a task, robot, panel or feedback condition starts a fresh episode.
The generated `hand/benchmarks.csv` has one row per case. A case selects one scene, one hand
model, one control panel and one feedback setting. Do not count each combination as a new task.
The browser requires WebAssembly, Web Workers, WebGL and SubtleCrypto. It loads the selected
assets and a bundled CPython interpreter. It requires no remote Python service.

* **Dex RUA** uses keyboard or button increments and grasp presets, inspired by
  [SkyDive-RUA-DexJoCo](https://github.com/Liang-ZX/SkyDive-RUA-DexJoCo).
  The independent RoboUI implementation supports both hand models and fixed-wrist tasks.
* **Joint targets** stages multiple absolute actuator targets before submission.
  Either panel can advance simulation time while holding the previous command.
* Both panels send only interpolated actuator targets. A damped Jacobian solver uses a
  separate forward-kinematics state for wrist commands. Six in-hand scenes lock the wrist.
  The other scenes preserve the stage or arm provided by the task.
* Four Three.js cameras render the live bodies and, for folding, the deforming sheet.
  The viewpoints and lighting are for the GUI. Both feedback modes show images, stage,
  time and user-selected targets. Touch adds world-frame palm coordinates and summed
  normal contact forces by digit and palm, including possible table or self-contact.
  These forces do not model hardware taxels. Vision hides both quantities.
* The simulation advances only during a command. The original Python session checks each
  control tick inside a worker. Pressing Finish early leaves the episode incomplete.
  A completed run rejects further motion. The browser can export a local JSON trace of
  targets, durations, settings, verdict, version and model hash. Treat results as
  browser experiments. They do not constitute official EFE leaderboard submissions.

## Rebuilding

Use a separate working directory outside the website. Export the following absolute paths
for the pinned EFE source tree, a scratch directory and this directory. The example assumes
a POSIX shell, Python 3.11 with the EFE asset requirements, Node 22 or newer, Git and the
Emscripten 4.0.20 toolchain.

```sh
export EXAM="$PWD"    # start in playground/hand/benchmarks/exam
export EFE=/path/to/embodied-first-exam
export WORK=/path/to/empty-directory
export MJ=/path/to/mujoco
mkdir -p "$WORK"
python -m pip install -r "$EFE/images/dexhand/requirements-assets.txt"
python -m pip install numpy==2.3.5 mujoco==3.4.0 scipy==1.16.3 trimesh==4.11.2 fastcdc==1.7.0 fast-simplification==0.2.0
(cd "$EFE" && python images/dexhand/prepare_assets.py)
export DEXHAND_ASSET_DIR="$EFE/images/dexhand/assets/hand"
export WUJI_ASSET_DIR="$EFE/images/dexhand/assets/wuji_v2_2"
export TIANJI_ASSET_DIR="$EFE/images/dexhand/assets/tianji"
export DEXHAND_TIANJI_DIR="$TIANJI_ASSET_DIR"
python prepare.py "$EFE" "$WORK/rt"
python export_all.py "$WORK/rt" "$WORK/packs" --jobs 2
```

`prepare.py` reads each task's Dockerfile COPY list without running the Dockerfile.
It verifies the actual task and helper files against the Git tree of the pinned revision.
On macOS arm64 the converted Tianji assets and the compiled paper model have different
hashes. The distributed build uses `prepare.py --arm64` with the explicit alternative
digests in `arm64.json`. This option accepts only that exact Tianji build and pins the
paper model for each hand. All edits are in the new staging directory. It does not
modify the original checkout or the success criteria. Native x86 and WebAssembly
trajectories can diverge in long contact sequences.

Use MuJoCo commit `e55fff5dea6f1d5dd7963ca52eecc41d05ad0922`. The static libraries built
for the sibling DexJoCo application may be reused. Otherwise build them first.

```sh
emcmake cmake -S "$MJ" -B "$WORK/wasm" -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DMUJOCO_BUILD_TESTS_WASM=OFF -DMUJOCO_ENABLE_AVX_INTRINSICS=OFF
cmake --build "$WORK/wasm" --target mujoco -j 6
bash build.sh "$MJ" "$WORK/wasm"
npm install --prefix "$WORK/js" --ignore-scripts pyodide@0.29.3
python vendor.py "$EFE" "$WORK/js/node_modules/pyodide"
python bundle.py "$WORK/packs"
node smoke.mjs
```

`pack.py` removes rendering-only mesh payloads from the physics model, checks inertias,
contact geometry and the initial dynamics against the source, and exports a reset
checkpoint and selected Python sources. The browser uses the original session and a
small MuJoCo binding for the methods they call. Scene-authoring code is not required
at runtime. The release has no policy, oracle trajectory or solution data.
`bundle.py` shares matching binary chunks across models, strips host paths and pins
digests. `vendor.py` checks NumPy against Pyodide's lockfile and includes runtime and
asset notices. See `web/blog/roboui/hand/media/benchmarks/exam/credits.txt`.

`smoke.mjs` uses the published model loader, MuJoCo, Pyodide, controller and reset
code for each of the 60 scene and robot combinations. It compares actuation with
holding still, tests locked wrists, checks both hands where applicable, and generates
all panel prompts. These are functional tests only. Build the complete site with
`python scripts/build.py` from the repository root to validate the catalog and links.
