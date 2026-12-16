# RoboUI hand environments

The site serves precompiled MuJoCo 3.17.0 models. Run `node playground/hand/benchmarks/check.mjs` from the repository root with Node 22+ to compare WASM with recorded Python trajectories. No Python packages are needed to open the playground. Runtime data and license texts are under `web/blog/roboui/hand/`.

## Task boundaries

- Shadow Hand and Adroit use the original MuJoCo dynamics, per-task action limits, frame skip, time limit and success tests from Gymnasium-Robotics. Each GUI reset restores one seed-0 initial condition. The interface specifies finger and base position targets in degrees or mm and holds them for the selected number of environment steps. Contact readings come from the MuJoCo touch sensors. Each attempt stops at the first success, time limit or manual finish. The interface reports a binary outcome, not the Gym return or a multi-seed evaluation.
- Bench2Dex 79 is a MuJoCo adaptation. Two Revo 3 hands with movable mounts replace the Isaac Lab hands and arms. The key spacing and dimensions are measured from the piano USD, with the 0.65 scene scale. The key springs, collision shapes and actuators are local. The hands may be operated independently or together. Curves control finger joints and wrist commands move the mounts. Forces come from simulated contacts. The two melody cursors use the original key IDs and press and release conditions. The site checks the final dwell separately.
- Collision meshes remain separate from display meshes. Display meshes are decimated, quantized and rendered in Three.js. The fixed-base tasks expose only supported axes. The GUI and camera do not participate in scoring.

## Rebuild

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
