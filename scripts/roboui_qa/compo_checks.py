"""CompoSuite reference-only condition tests and independent native replays.

For --fixtures we feed boundary values directly into _check_success on a
separate instance. These synthetic states never count as successful episodes.
For --replay we call only reset and step, using the exported policy commands.
"""

import argparse
import json
from pathlib import Path

import numpy as np
from export_roboui_compo import NAMES, create, dump, key_for


def fixtures(env, rule):
    d = env.sim.data._data
    p = d.xpos[env.obj_body_id]
    hand = d.site_xpos[env.robots[0].eef_site_id]
    rows = []

    def check(label, want):
        hit = bool(env._check_success())
        assert hit == want, (rule, label, hit)
        rows.append({"label": label, "obj": p.copy(), "hand": hand.copy(), "hit": hit})

    check("reset", False)
    if rule["kind"] == "Push":
        p[:] = [*rule["xy"], rule["floor"] + 0.05]
        check("at goal", True)
        for dx in (0.029999, 0.030001):
            p[0] = rule["xy"][0] + dx
            check("radius", dx < 0.03)
        p[:] = [*rule["xy"], rule["floor"] + 0.100001]
        check("overlift", False)
        return rows
    lo, hi = np.array(rule["lo"]), np.array(rule["hi"])
    center = (lo + hi) / 2
    p[:] = center
    near = rule["kind"] == "PickPlace"
    if near:
        hand[:] = center
    else:
        hand[:] = hi + 0.2
    check("inside", True)
    for i in range(3):
        for value in (lo[i], hi[i]):
            p[:] = center
            p[i] = value
            if near:
                hand[:] = p
            check(f"boundary {i}", False)
    p[:] = center
    if near:
        hand[:] = p
        for dx in (0.077, 0.078):
            hand[0] = p[0] + dx
            check("reach", dx == 0.077)
    elif rule["kind"] == "Trashcan":
        hand[:] = center
        check("hand inside", False)
    return rows


def replay(env, run):
    count = 0
    first = None
    stopped = None
    for move in run["inputs"]:
        for action in move["actions"]:
            if first or stopped:
                break
            _, reward, done, info = env.step(np.array(action, dtype=np.float64))
            count += 1
            assert bool(env._check_success()) == bool(info["Success"]) == (reward == 1)
            if info["Success"]:
                first = count
            if done:
                stopped = count
    assert count == run["environmentSteps"] or first or stopped
    if first is None and stopped is None:
        assert run["score"] == 0, "Browser goal did not reproduce in the native run"
    return {
        "task": run["native"], "moves": run["moves"], "steps": count,
        "browserSteps": run["environmentSteps"], "first": first, "stopped": stopped,
        "success": bool(first), "withinLimitSuccess": bool(first and first <= env.horizon),
        "browserScore": run["score"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--fixtures", type=Path, help="Directory with exported snapshots")
    group.add_argument("--replay", type=Path, help="Browser results, either an array or one object")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--practice", action="store_true")
    args = parser.parse_args()
    if args.fixtures:
        rows = {}
        for name in NAMES:
            key = key_for(name)
            env = create(name)
            try:
                cfg = json.loads((args.fixtures / (key + ".json")).read_text())["cfg"]
                rows[key] = fixtures(env, cfg["rule"])
                print(key, len(rows[key]), flush=True)
            finally:
                env.close()
    else:
        runs = json.loads(args.replay.read_text())
        if isinstance(runs, dict):
            runs = [runs]
        rows = []
        for run in runs:
            assert run["native"] in NAMES
            env = create(run["native"], practice=args.practice)
            try:
                rows.append(replay(env, run))
                print(rows[-1], flush=True)
            finally:
                env.close()
    args.out.write_text(dump(rows) + "\n")
