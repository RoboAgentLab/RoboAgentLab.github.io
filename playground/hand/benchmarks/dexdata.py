"""Read DexJoCo v1.1 task definitions and individual rand_obj rollouts."""
import importlib
import inspect
import json
from pathlib import Path

import mujoco as mj
import numpy as np



TASKS = ("click_mouse", "water_plant", "fold_glasses", "pick_bucket", "pinch_tongs", "hammer_nail",
         "bimanual_assembly", "bimanual_hanoi", "bimanual_unlock_ipad", "bimanual_microwave_cook",
         "bimanual_photograph")


def create(name):
    assert name in TASKS
    module = importlib.import_module("dexjoco.envs." + name)
    cls, = [c for s, c in inspect.getmembers(module) if s.endswith("Env")]
    env = cls(render_mode="none", action_format="quaternion")
    assert not env.randomize and not env.randomize_dynamics
    assert mj.__version__ == "3.4.0"
    return module, env


def example(root, name, episode=0, actions=True):
    scope = Path(root) / "rand_obj" / name
    with (scope / "replay_initial_values.jsonl").open() as f:
        record = next(x for x in map(json.loads, f) if x["episode_index"] == episode)
    initial = record["replay_initial_values"]
    if not actions:
        return initial
    import pyarrow.parquet as pq
    data = pq.read_table(scope / "data", columns=["action", "frame_index"],
                         filters=[("episode_index", "=", episode)]).sort_by("frame_index")
    targets = np.asarray(data.column("action").to_pylist(), dtype=np.float64)
    assert targets.ndim == 2 and len(targets) > 0
    return initial, targets


def rollout(name, data_dir, episode, dump=None):
    module, env = create(name)
    initial, actions = example(data_dir, name, episode)
    env.reset(seed=0, options={"initial_state": initial})
    frames = []
    # The published replay loop allows up to 60 additional holds of the last action.
    for i in range(1, len(actions)+61):
        action = actions[min(i-1, len(actions)-1)]
        _, _, done, out, info = env.step(action)
        if dump is not None and (i % 10 == 0 or i <= 10 or done or out):
            frames.append(dict(step=i, qpos=env.data.qpos.tolist(), ctrl=env.data.ctrl.tolist()))
        if done or out:
            break
    result = dict(name=name, episode=episode, version=mj.__version__, n=i,
                  source_steps=len(actions), success=bool(info["is_success"]))
    if dump is not None:
        (Path(dump) / f"{name}-{episode}.json").write_text(json.dumps(
            dict(result=result, frames=frames, actions=actions.tolist()), separators=(",", ":")))
    env.close()
    return result


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--episode", type=int, default=0)
    parser.add_argument("--tasks", nargs="+", choices=TASKS, default=TASKS)
    parser.add_argument("--dump", type=Path)
    options = parser.parse_args()
    if options.dump is not None:
        options.dump.mkdir(exist_ok=True, parents=True)
    for task in options.tasks:
        print(json.dumps(rollout(task, options.root, options.episode, options.dump)), flush=True)
