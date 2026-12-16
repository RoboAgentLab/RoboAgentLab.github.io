"""Replay a downloaded DexJoCo RoboUI JSON in the pinned Python environment."""
import argparse
import json
from pathlib import Path

import numpy as np

from dexdata import create, example


def replay(run, root):
    assert run["schema"] == "roboui.benchmarks.v1" and run["suite"] == "dexjoco"
    assert run["simulator"] == "MuJoCo 3.4.0" and run["native_action"]["dataset"] == "rand_obj"
    name = run["task"]
    _, env = create(name)
    try:
        initial = example(root, name, run["episode"], actions=False)
        env.reset(seed=run["seed"], options={"initial_state":initial})
        ticks, success, end = 0, False, False
        peak = 0.
        for frame in run["trace"]:
            for values in frame.get("native",[]):
                action = np.asarray(values,dtype=np.float64)
                assert action.shape == (env.action_dim,) and np.isfinite(action).all()
                _,_,done,out,info = env.step(action)
                ticks += 1
                success = bool(info["is_success"])
                end = done or out
                if end:
                    break
            if ticks == frame["steps"]:
                peak = max(peak,float(np.max(np.abs(np.asarray(frame["qpos"])-env.data.qpos))))
            if end:
                break
            assert ticks == frame["steps"]
        return dict(task=name,source="DexJoCo 1.1 / MuJoCo 3.4.0",
                    browser_steps=run["result"]["steps"],python_steps=ticks,
                    browser_success=run["result"]["success"],python_success=success,
                    peak_sampled_qpos_difference=peak)
    finally:
        env.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root",type=Path)
    parser.add_argument("log",type=Path)
    args = parser.parse_args()
    result = replay(json.loads(args.log.read_text()),args.root)
    print(json.dumps(result,indent=2))
    assert result["browser_success"] == result["python_success"]
