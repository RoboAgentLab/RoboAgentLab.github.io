"""Check Play's four-channel gym-hil commands against the unmodified Python tasks.

Run in the exporter's environment. Act only through env.step for replay.
Static fixtures below are separate from all browser attempts.
"""

import argparse
import json
import sys
from pathlib import Path

import gymnasium as gym
import mujoco
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from export_roboui_hil import SEED, TASKS, create


def replay(run):
    name = run["native"]
    assert name in TASKS and run["sourceVersion"] == "0.1.14" and run["seed"] == SEED
    env = create(name)
    try:
        assert isinstance(env, gym.wrappers.TimeLimit)
        cap = env.spec.max_episode_steps
        assert cap == run["nativeTimeLimit"] == 100
        assert run["moves"] == len(run["inputs"])
        steps = 0
        first = ended = truncated = None
        for command in run["inputs"]:
            assert command["steps"] == len(command["actions"]) == len(command["penalties"])
            for a, penalty in zip(command["actions"], command["penalties"], strict=True):
                assert not ended
                a = np.array(a, dtype=np.float32)
                assert env.action_space.contains(a)
                # A second phase for extended practice continues the very
                # same state through the original wrappers below TimeLimit.
                runner = env if steps < cap else env.env
                _, reward, done, trunc, info = runner.step(a)
                steps += 1
                assert info["discrete_penalty"] == penalty
                if trunc:
                    assert steps == cap
                    truncated = steps
                if info["succeed"]:
                    first = steps
                if done:
                    ended = steps
        assert steps == run["environmentSteps"] and steps > 0
        assert (first is not None) == run["check"]["success"] == (run["score"] == 100)
        assert (bool(ended) and not first) == run["check"]["outside"]
        assert reward == run["lastReward"] and run["check"]["step"] == steps
        assert (truncated is not None) == run["truncated"]
        assert (steps > cap) == run["pastTimeLimit"]
        assert (first is not None and steps <= cap) == run["withinLimitSuccess"]
        assert abs(run["simulationSeconds"] - env.unwrapped.data.time) < 1e-6
        return {
            "task": name,
            "moves": run["moves"],
            "steps": steps,
            "first": first,
            "reward": reward,
            "success": bool(first),
            "truncatedAt": truncated,
            "withinLimitSuccess": run["withinLimitSuccess"],
        }
    finally:
        env.close()


def fixtures(out):
    for name, (key, *_) in TASKS.items():
        env = create(name)
        try:
            u = env.unwrapped
            m, d = u.model, u.data
            assert u.reward_type == "sparse"
            rows = []

            def record(m=m, d=d, rows=rows, u=u):
                mujoco.mj_forward(m, d)
                rows.append({"q": d.qpos.tolist(), "success": bool(u._compute_reward() == 1.0)})

            record()
            if key == "hil-pick":
                for z in [-0.01, 0.0999, 0.1001, 0.15]:
                    d.joint("block").qpos[2] = u._z_init + z
                    record()
            else:
                for i in range(1, 6):
                    d.joint(f"block{i}").qpos[:3] = d.sensor(f"target{i}_pos").data + [0, 0, 0.02]
                    record()
                for i in range(1, 6):
                    j = d.joint(f"block{i}")
                    for x in [0.021, 0.023, -0.031]:
                        j.qpos[0] = 0.5 + x
                        record()
                    j.qpos[0] = 0.5
            assert {r["success"] for r in rows} == {False, True}
            (out / (key + ".checks.json")).write_text(json.dumps(rows) + "\n")
        finally:
            env.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", type=Path)
    parser.add_argument("--replay", type=Path, nargs="+")
    args = parser.parse_args()
    if args.fixtures:
        args.fixtures.mkdir(parents=True, exist_ok=True)
        fixtures(args.fixtures)
    for f in args.replay or []:
        trials = json.loads(f.read_text())
        result = [replay(r) for r in trials]
        print(result, flush=True)
        f.with_suffix(".python.json").write_text(json.dumps(result, indent=2) + "\n")
