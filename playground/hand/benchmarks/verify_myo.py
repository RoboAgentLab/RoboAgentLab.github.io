"""Replay a MyoHand browser trace with the corresponding Gymnasium task."""

import gzip
import json
import sys
from importlib.metadata import version
from pathlib import Path

import gymnasium as gym
import mujoco
import myosuite  # noqa: F401
import numpy as np

from export import OUT


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compare(actual, expected, tol, what):
    require(np.shape(actual) == np.shape(expected), f"{what} shape")
    np.testing.assert_allclose(
        actual, expected, rtol=0, atol=tol, equal_nan=False, err_msg=what
    )


def command(data):
    require(len(data) == 39, "Expected 39 normalized muscle inputs")
    target = np.asarray(data, dtype=np.float64)
    require(
        target.shape == (39,) and np.isfinite(target).all() and abs(target).max() <= 1,
        "Invalid control",
    )
    return target


def loads(env, cfg):
    m, d = env.model, env.data
    ids = cfg["ref"]
    out = np.zeros(6)
    wrench = np.empty(6)
    for k, c in enumerate(d.contact):
        i, j = m.geom_bodyid[c.geom]
        if ids["obj"] not in (i, j):
            continue
        other = j if i == ids["obj"] else i
        if other in (0, ids.get("ref"), ids["obj"]):
            continue
        slot = next(
            (digit for digit, bodies in enumerate(ids["segments"]) if other in bodies),
            5,
        )
        mujoco.mj_contactForce(m, d, k, wrench)
        out[slot] += max(0, wrench[0])
    return out


def replay(path):
    run = json.loads(Path(path).read_text())
    require(run["suite"] == "myosuite", "Expected MyoSuite")
    index = read(OUT / "myo-catalog.json.gz")
    item = next((r for r in index.values() if r["native"] == run["native"]), None)
    require(item is not None, "Unrecognized task")
    cfg = read(OUT / f"myo-{item['key']}.json.gz")
    for key in ["source", "seed", "model", "controls"]:
        require(cfg[key] == run[key], key)
    require(run["mujoco"] == cfg["version"] == mujoco.__version__, "Engine version")
    require(
        version("myosuite") == "3.1.0" and version("myo-sim") == "0.2.5",
        "MyoSuite version",
    )
    require(
        run["frame_ms"] == round(1000 * cfg["timestep"] * cfg["substeps"]), "Frame rate"
    )
    require(
        run["limit"] == item["frames"]
        and 0 < run["frames"] == len(run["rows"]) <= item["frames"],
        "Frame count",
    )
    touch = run["mode"] == "touch"
    require((touch and item["contact"]) or run["mode"] == "vision", "Feedback mode")
    env = gym.make(item["native"])
    ended = False
    tol = 5e-4 if item["family"] == "KeyTurn" else 1e-4
    total = 0.0
    hits = []
    last_command = 0
    count = 0
    try:
        env.reset(seed=item["seed"])
        u = env.unwrapped
        for i, row in enumerate(run["rows"], 1):
            at = f"{item['native']} frame {i}"
            require(not ended and row["count"] == i, at)
            require(row["ui"] in ("muscles", "synergy"), f"{at} control panel")
            if row["command"] != last_command:
                require(row["command"] == last_command + 1, f"{at} command")
                require(not last_command or count in (1, 2, 5, 10), f"{at} duration")
                last_command += 1
                count = 0
                vector = row["input"]
                panel = row["ui"]
            count += 1
            require(
                1 <= count <= 10 and vector == row["input"] and panel == row["ui"],
                f"{at} batch",
            )
            _, reward, term, trunc, info = env.step(command(vector))
            d = u.data
            result = info["rwd_dict"]
            solved = bool(result["solved"])
            compare(row["time"], d.time, 1e-8, at + " time")
            compare(row["ctrl"], d.ctrl, 1e-9, at + " excitation")
            compare(row["act"], d.act, 1e-8, at + " activation")
            compare(row["qpos"], d.qpos, tol, at + " pose")
            compare(row["reward"], reward, tol, at + " reward")
            compare(row["sparse"], result["sparse"], tol, at + " sparse")
            require(
                row["done"] is bool(term) and row["truncated"] is bool(trunc),
                at + " stop flags",
            )
            require(row["solved"] is solved, at + " solved")
            require(("loads" in row) == touch, at + " sensors")
            if touch:
                # Contact impulses are more sensitive than joint angles near separation.
                compare(row["loads"], loads(u, cfg), 0.1, at + " normal force in N")
            if solved:
                hits.append(i)
            total += float(reward)
            ended = term or trunc
        require(
            last_command == run["commands"] and (ended or count in (1, 2, 5, 10)),
            "Command count",
        )
        require(
            run["status"] in (("ended",) if ended else ("incomplete", "in-progress")),
            "Episode status",
        )
        require(
            len(hits) == run["solved_frames"]
            and (hits[0] if hits else None) == run["first_solved"],
            "Solved frames",
        )
        compare(run["return"], total, tol * run["frames"], "Episode return")
        print(
            item["native"], run["status"], len(hits), "solved frames of", run["frames"]
        )
    finally:
        env.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Pass one or more MyoSuite Save JSON files.")
    for path in sys.argv[1:]:
        replay(path)
