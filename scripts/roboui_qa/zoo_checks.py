"""Exercise upstream success conditions separately from ordinary GUI replays."""

import argparse
import json
from pathlib import Path

import mujoco
import numpy as np
from export_roboui_zoo import GOALS, create, dump, snapshot


def fixtures(env, cfg):
    m, d = env.sim.model._model, env.sim.data._data
    rows = []
    r = cfg["rule"]

    def addr(body):
        j = m.body_jntadr[body]
        assert j >= 0 and m.jnt_type[j] == 0
        return m.jnt_qposadr[j]

    def put(body, p):
        i = addr(body)
        d.qpos[i : i + 3] = p
        d.qpos[i + 3 : i + 7] = [1, 0, 0, 0]

    def check(label, want, on=False, used=False):
        if r["kind"] == "kitchen":
            env.buttons_on[1] = on
            env.has_stove_turned_on = used
        mujoco.mj_forward(m, d)
        hit = bool(env._check_success())
        assert hit == want, (cfg["id"], label, hit)
        rows.append({"label": label, "q": d.qpos.copy(), "hit": hit, "on": on, "used": used})

    check("initial", False)
    if r["kind"] == "drawer":
        b = r["body"]
        put(b, [0, 0.26, 0.963])
        check("inside", True)
        d.qpos[r["drawer"]] = -0.018
        check("not closed", False)
        d.qpos[r["drawer"]] = 0
        for j, p in enumerate(([0, 0.26, 0.939], [0, 0.26, 1.001], [0, 0.219, 0.96])):
            put(b, p)
            check("outside " + str(j), False)
        return rows
    k = r.get("variant", -2)
    tool = r["kind"] == "tool"
    target = (
        np.array([0.0, 0.18, 0.902])
        if tool
        else np.array([0.05, 0.20, 0.916])
        if k in (0, 4, 6)
        else d.xpos[r["serving"]].copy() + [0, 0, 0.024]
    )
    on = k in (2, 6)
    used = k == -1

    def place(p):
        put(r["pot"], p)
        put(r["food"], p + [0, 0, 0.027])

    place(target)
    check("match", True, on, used)
    put(r["food"], target + [0, 0, 0.11])
    check("suspended", False, on, used)
    place(target + [0.17, 0, 0])
    check("moved together", tool, on, used)
    if not tool:
        place(target)
        if k in (0, 1, 5, 7, 8):
            d.qpos[r["drawer"]] = -0.02
            check("drawer open", False, on, used)
            d.qpos[r["drawer"]] = 0
        if k in (-1, 1, 2, 6, 7, 8):
            check("other switch state", False, not on, used)
        if k == -1:
            check("stove never used", False)
    return rows


def replay(env, run):
    count = 0
    done = False
    reward = None
    first = None
    last_start = 0
    for row in run["inputs"]:
        last_start = count
        assert len(row["actions"]) == row["steps"]
        for a in row["actions"]:
            _, reward, done, _ = env.step(np.asarray(a))
            count += 1
            if done and first is None:
                first = count
    assert count == run["environmentSteps"]
    return {
        "task": run["native"],
        "steps": count,
        "first": first,
        "first_in_final_command": first is not None and first > last_start,
        "step_delta": count - first if first is not None else None,
        "success": bool(done),
        "web_score": run["score"],
        "time": env.sim.data._data.time,
        "reward": reward,
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--traces", type=Path)
    ap.add_argument("--replay", type=Path, nargs="+")
    ap.add_argument(
        "--timing",
        choices=("step", "command"),
        default="step",
        help="Require the same first success step or, explicitly, the same GUI command.",
    )
    opts = ap.parse_args()
    if opts.traces:
        for name, (key, *_) in GOALS.items():
            env = create(name)
            try:
                rows = fixtures(env, snapshot(env, name)["cfg"])
                (opts.traces / (key + ".checks.json")).write_text(dump(rows))
                print(name, len(rows), flush=True)
            finally:
                env.close()
    errors = []
    for path in opts.replay or []:
        data = json.loads(path.read_text())
        outputs = []
        for run in data if isinstance(data, list) else [data]:
            assert run["native"] in GOALS
            env = create(run["native"])
            try:
                record = replay(env, run)
                outputs.append(record)
                print(dump(record), flush=True)
                if (
                    record["success"] != (record["web_score"] == 100)
                    or (record["first"] is not None and not record["first_in_final_command"])
                    or (opts.timing == "step" and record["first"] not in (None, record["steps"]))
                    or ("lastReward" in run and record["reward"] != run["lastReward"])
                    or abs(record["time"] - run["simulationSeconds"]) > 1e-5
                ):
                    errors.append(record["task"])
            finally:
                env.close()
        if not outputs:
            raise ValueError("Empty trial export")
        path.with_suffix(".python.json").write_text(
            dump(outputs if isinstance(data, list) else outputs[0])
        )
    if errors:
        raise SystemExit("Different time, first success, reward or final check: " + ", ".join(errors))
