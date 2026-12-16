"""Run exported SO-101 actions on upstream 0.12.1, plus independent checks."""
import argparse
import json
import sys
from pathlib import Path

import gymnasium as gym
import mujoco
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from export_roboui_nexus import SEED, TASKS, create


def replay(run):
    name = run["native"]
    assert name in TASKS and run["sourceVersion"] == "0.12.1" and run["seed"] == SEED
    assert run["physics"] == "3.17.0"
    env, _ = create(name)
    try:
        assert isinstance(env, gym.wrappers.TimeLimit)
        cap = env.spec.max_episode_steps
        assert cap == run["nativeTimeLimit"]
        assert len(run["inputs"]) == run["moves"]
        steps = 0
        first = truncated = None
        start = env.unwrapped.data.time
        for command in run["inputs"]:
            assert command["steps"] == len(command["actions"])
            for raw in command["actions"]:
                assert first is None
                action = np.array(raw, dtype=np.float32)
                assert env.action_space.contains(action)
                assert np.array_equal(action, raw)
                runner = env if steps < cap else env.env
                _, _, term, trunc, info = runner.step(action)
                steps += 1
                assert bool(term) == bool(info["success"])
                if trunc:
                    assert steps == cap
                    truncated = steps
                if info["success"]:
                    first = steps
        assert 0 < steps == run["environmentSteps"] == run["check"]["step"]
        assert (first is not None) == run["check"]["success"] == (run["score"] == 100)
        assert (truncated is not None) == run["truncated"]
        assert (steps > cap) == run["pastTimeLimit"]
        assert (first is not None and steps <= cap) == run["withinLimitSuccess"]
        assert abs(run["simulationSeconds"] - (env.unwrapped.data.time - start)) < 1e-7
        return {"task": name, "moves": run["moves"], "steps": steps, "first": first,
                "success": bool(first), "truncatedAt": truncated,
                "withinLimitSuccess": run["withinLimitSuccess"]}
    finally:
        env.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", type=Path, nargs="+")
    args = parser.parse_args()
    for path in args.replay or []:
        data = json.loads(path.read_text())
        rows = []
        for run in data if isinstance(data, list) else [data]:
            print(run['native'], flush=True)
            rows.append(replay(run))
            print(rows[-1], flush=True)
        path.with_suffix(".python.json").write_text(json.dumps(rows, indent=2)+"\n")
