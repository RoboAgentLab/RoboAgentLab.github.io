"""Re-run an exported RoboUI Gym attempt in the unmodified Python environment."""
import json
import sys
from pathlib import Path

import gymnasium as gym
import gymnasium_robotics  # noqa F401
import numpy as np


def verify(path):
    run = json.loads(Path(path).read_text())
    assert run["suite"] in ("shadow", "adroit")
    env = gym.make(run["task"])
    env.reset(seed=run["seed"])
    task = env.unwrapped
    m, d = task.model, task.data
    limits = m.actuator_ctrlrange
    target = np.clip(d.actuator_length, *limits.T)
    length = 2 if run["suite"] == "shadow" else m.nu-22
    step, success, drift = 0, False, 0
    frames = {frame["steps"]: frame["qpos"] for frame in run["trace"]}
    for action in run["actions"]:
        assert step == action["begin"]
        if action["type"] == "native":
            target[:length] = [n/1000 if "ART" in m.actuator(i).name else np.deg2rad(n)
                               for i, n in enumerate(action["base"])]
        elif action["type"] == "angles":
            target[length:] = np.deg2rad(action["deg"])
        else:
            assert action["type"] == "hold"
        ctrl = (target-limits.mean(axis=1))*2/np.diff(limits).ravel()
        for _ in range(action["steps"]):
            _, _, terminated, truncated, info = env.step(ctrl)
            success = bool(info["success" if run["suite"] == "adroit" else "is_success"])
            step += 1
            if step in frames:
                drift = max(drift, float(np.max(np.abs(d.qpos-frames[step]))))
            if terminated or success or truncated:
                break
        assert step == action["end"]
    env.close()
    assert step == run["result"]["steps"]
    assert success == run["result"]["success"]
    print(json.dumps(dict(task=run["task"], seed=run["seed"], max_abs_qpos_error=drift, steps=step, success=success)))


if __name__ == "__main__":
    verify(sys.argv[1])
