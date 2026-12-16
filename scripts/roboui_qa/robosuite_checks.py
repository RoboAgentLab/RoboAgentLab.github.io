"""Offline robosuite checks. The static fixtures never count as rollouts."""

import argparse
import json
from pathlib import Path

import mujoco
import numpy as np
from export_roboui_robosuite import GOALS, create, dump, record, slug


def cases(e, cfg):
    m, d = e.sim.model._model, e.sim.data._data
    original = d.qpos.copy()
    rule = cfg["rule"]
    kind = rule["kind"]
    checks = []

    def offset(body):
        j = m.body_jntadr[body]
        assert j >= 0 and m.jnt_type[j] == 0
        return m.jnt_qposadr[j]

    def sample(label, expected):
        mujoco.mj_forward(m, d)
        hit = bool(e._check_success())
        assert hit == expected, (cfg["id"], label, hit)
        checks.append({"label": label, "q": d.qpos.copy(), "hit": hit})

    sample("initial", False)
    if kind in ("lift", "door"):
        addr = rule["addr"] if kind == "door" else offset(rule["body"]) + 2
        threshold = 0.3 if kind == "door" else rule["z"]
        for delta in [-0.001, 0.0, 0.001]:
            d.qpos[addr] = threshold + delta
            sample(f"{kind} {delta:+g}", delta > 0)
    elif kind == "stack":
        a, b = (offset(cfg["bodies"][k]) for k in ("cubeA", "cubeB"))
        d.qpos[a : a + 3] = d.qpos[b : b + 3] + [0.0, 0.0, 0.043]
        sample("contact and released", True)
        d.qpos[a + 2] += 0.015
        sample("above but not touching", False)
        d.qpos[a : a + 3] = d.qpos[b : b + 3]
        d.qpos[a] += 0.033
        sample("touching at table level", False)
    else:
        for i, part in enumerate(rule["parts"]):
            addr = offset(part["body"])
            if kind == "peg":
                p = d.xpos[part["peg"]].copy()
                p[2] = part["z"] - 0.02
            else:
                p = np.mean([part["low"], part["high"]], axis=0)
            d.qpos[addr : addr + 3] = p
            sample(f"after placing {part['name']}", i == len(rule["parts"]) - 1)
        for part in rule["parts"]:
            addr = offset(part["body"])
            center = d.qpos[addr : addr + 3].copy()
            for j in range(3):
                if kind == "peg":
                    boundary = part["z"] if j == 2 else center[j] + 0.03
                else:
                    boundary = part["high"][j]
                for delta in (-0.001, 0.001):
                    d.qpos[addr + j] = boundary + delta
                    sample(f"{part['name']} axis {j} {delta:+g}", delta < 0)
                d.qpos[addr + j] = center[j]
            if kind == "bin":
                d.qpos[addr : addr + 3] = part["low"]
                sample("outside lower limit", False)
                d.qpos[addr : addr + 3] = center
    d.qpos[:] = original
    sample("restored", False)
    return checks


def replay(e, run):
    steps = 0
    reward = None
    first = None
    for entry in run["inputs"]:
        assert entry["steps"] == len(entry["actions"])
        for action in entry["actions"]:
            _, reward, _, _ = e.step(np.array(action))
            steps += 1
            if first is None and e._check_success():
                first = steps
    assert steps == run["environmentSteps"]
    return {
        "task": run["native"],
        "steps": steps,
        "reward": reward,
        "first": first,
        "success": bool(e._check_success()),
        "web_score": run["score"],
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--traces", type=Path)
    ap.add_argument("--replay", nargs="*", type=Path)
    opts = ap.parse_args()
    if opts.traces:
        for task in GOALS:
            env = create(task)
            try:
                cfg = record(env, task)["cfg"]
                rows = cases(env, cfg)
                (opts.traces / (slug(task) + ".checks.json")).write_text(dump(rows))
                print(task, len(rows), flush=True)
            finally:
                env.close()
    mismatch = []
    for path in opts.replay or []:
        # A public Export JSON contains a list. A single isolated trial is
        # also accepted, including empty submissions used as negative controls.
        data = json.loads(path.read_text())
        runs = data if isinstance(data, list) else [data]
        outputs = []
        if not runs:
            raise ValueError("Empty export")
        for run in runs:
            name, robot = run["native"].split("/")
            assert name in GOALS and robot == "Panda"
            env = create(name)
            try:
                info = replay(env, run)
                outputs.append(info)
                print(path.name, dump(info), flush=True)
                if info["success"] != (info["web_score"] == 100):
                    mismatch.append(run["native"])
            finally:
                env.close()
        path.with_suffix(".python.json").write_text(
            dump(outputs if isinstance(data, list) else outputs[0])
        )
    if mismatch:
        raise SystemExit("Different final success decisions: " + ", ".join(mismatch))
