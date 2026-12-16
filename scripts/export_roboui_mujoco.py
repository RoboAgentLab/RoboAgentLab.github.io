"""Refresh the browser fixtures from locally installed, pinned upstream tasks.

Run offline with Python 3.11, mujoco 3.3.7, metaworld 3.0.0,
gymnasium-robotics 1.4.2 and panda_mujoco_gym e9881d993234875ee1d55d717176bf7999bdb583.
The Pages build only needs the exported data. The optional verification traces
are local test inputs. They never go into a production build.
"""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
from importlib.metadata import version
import json
from pathlib import Path
import random
import struct
import xml.etree.ElementTree as ET

import gymnasium as gym
import gymnasium_robotics
import metaworld
from metaworld.env_dict import ALL_V3_ENVIRONMENTS_GOAL_OBSERVABLE
from metaworld.policies import ENV_POLICY_MAP
import mujoco
import numpy as np
import panda_mujoco_gym

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "playground/mujoco"
SEED = 42
SUITES = {
    "mw": ("Meta-World", "Sawyer", "3.0.0", "Farama-Foundation/Metaworld"),
    "fetch": ("Gymnasium Robotics", "Fetch", "1.4.2", "Farama-Foundation/Gymnasium-Robotics"),
    "franka": ("Panda MuJoCo Gym", "Franka Panda", "e9881d9", "zichunxx/panda_mujoco_gym"),
}


def dump(obj):
    def plain(x):
        if isinstance(x, (np.ndarray, np.generic)):
            return x.tolist()
        raise TypeError(type(x))
    return json.dumps(obj, default=plain, separators=(",", ":"), allow_nan=False, ensure_ascii=False)


def pack(files):
    entries = sorted(files.items())
    header = dump([(k, len(v)) for k, v in entries]).encode()
    body = struct.pack("<I", len(header)) + header + b"".join(v for _, v in entries)
    return gzip.compress(body, compresslevel=9, mtime=0)


def list_tasks():
    for name in sorted(ALL_V3_ENVIRONMENTS_GOAL_OBSERVABLE):
        native = name.removesuffix("-goal-observable")
        yield "mw", "mw-" + native.removesuffix("-v3"), native
    for prefix, names in [("fetch", ["Reach", "PickAndPlace", "Push", "Slide"]),
                          ("franka", ["PickAndPlace", "Push", "Slide"])]:
        for task in names:
            native = "Fetch" + task + "-v4" if prefix == "fetch" else "Franka" + task + "Sparse-v0"
            yield prefix, prefix + "-" + ("pick-place" if task == "PickAndPlace" else task.lower()), native


def load_env(family, native, seed):
    np.random.seed(seed)
    random.seed(seed)
    if family == "mw":
        env = ALL_V3_ENVIRONMENTS_GOAL_OBSERVABLE[native + "-goal-observable"](seed=seed)
    else:
        env = gym.make(native).unwrapped
    observation, _ = env.reset(seed=seed)
    return env, observation


def assets(env, family):
    """Keep the original MJCF (including includes), mesh and texture files."""
    xml = Path(env.fullpath).resolve()
    root = xml.parent if family == "franka" else xml.parent.parent
    result = {}

    def put(path):
        path = path.resolve()
        key = path.relative_to(root).as_posix()
        result[key] = path.read_bytes()
        return key

    def add_xml(path):
        key = put(path)
        for tag in ET.fromstring(result[key]).iter("include"):
            ref = tag.attrib["file"]
            asset = xml.parent / ref
            add_xml(asset if asset.exists() else path.parent / ref)
        return key

    model = add_xml(xml)
    compiler = ET.parse(xml).find("compiler")
    for item in env.model.paths.split(b"\0"):
        if not item:
            continue
        ref = item.decode()
        folder = "texturedir" if ref.lower().endswith(".png") else "meshdir"
        directory = compiler.get(folder, "") if compiler is not None else ""
        put(xml.parent / directory / ref)
    return model, result


def snapshot(family, key, native, env, model, seed):
    m, d = env.model, env.data
    mw = family == "mw"
    target = env._target_pos if mw else env.goal
    original = mujoco.MjModel.from_xml_path(env.fullpath)
    # Changes made at reset must be applied after compilation. In particular,
    # writing the weld before compilation would change the reference pose.
    changes = {}
    for name in ("body_pos", "body_quat", "geom_pos", "geom_quat", "eq_data",
                 "site_pos", "site_quat", "geom_rgba", "qpos0", "eq_solref"):
        init, value = getattr(original, name).ravel(), getattr(m, name).ravel()
        if not np.array_equal(init, value):
            changes[name] = [[i, value[i]] for i in np.flatnonzero(init != value)]
    state = {name: getattr(d, name).ravel().copy() for name in (
        "qpos", "qvel", "act", "ctrl", "mocap_pos", "mocap_quat", "qacc_warmstart", "eq_active")}
    settings = dict(id=key, native=native, family=family, sourceVersion=SUITES[family][2],
                    xml=model, seed=seed, time=d.time, changes=changes, state=state,
                    target=np.array(target).copy(), radius=env.TARGET_RADIUS if mw else env.distance_threshold,
                    steps=env.frame_skip if mw else env.n_substeps * (10 if family == "franka" else 1),
                    hasGrip=not getattr(env, "block_gripper", False),
                    shape=[m.nbody, m.ngeom, m.njnt, m.nsite, m.nq, m.nv, m.nu, m.nmocap])
    if mw:
        settings.update(low=env.mocap_low, high=env.mocap_high, scale=env.action_scale,
                        marker={k: v.copy() for k, v in env._target_site_config})
        if key == "mw-stick-push":
            settings.update(stickZ=env.stick_init_pos[2], stickGeom=env._get_id_main_object())
    elif family == "franka":
        settings["rotation"] = env.grasp_site_pose
    return settings


def waypoint_actions(env, observation, native, family):
    """Fixed test gestures for the seed-42 Fetch and Panda fixtures."""
    data = json.loads((ROOT / "scripts/roboui_qa/arm_waypoints.json").read_text())
    key = next(k for f, k, n in list_tasks() if n == native)
    target = 1
    follow = 4 if family == "fetch" else 1
    for command in data[key]:
        goal = np.array(command["xyz"])
        if "opening" in command:
            target = 2 * command["opening"] - 1
        tcp = observation["observation"][:3]
        length = max(1, int(np.ceil(np.max(np.abs(goal - tcp)) / .05)))
        for k in range(min(length + follow, 32)):
            error = goal - tcp
            action = np.zeros(env.action_space.shape)
            action[:3] = error / max(.05, np.max(np.abs(error)))
            if len(action) == 4 and not env.block_gripper:
                action[3] = target
            observation = yield action
            tcp = observation["observation"][:3]
            if (k >= length - 1 and np.linalg.norm(tcp - goal) < .0008
                    and ("opening" not in command or k >= follow - 1)):
                break


def trace(env, observation, native, family):
    """Record reference states for the offline Python to WASM test."""
    mw = family == "mw"
    policy = ENV_POLICY_MAP[native]() if mw else None
    controller = None if mw else waypoint_actions(env, observation, native, family)
    steps = []
    for i in range(500):
        if mw:
            action = policy.get_action(observation)
        else:
            try:
                action = controller.send(observation if i else None)
            except StopIteration:
                break
        action = np.clip(action, -1, 1).astype(np.float64)
        observation, _, terminated, truncated, info = env.step(action)
        ok = bool(info["success"] if mw else info["is_success"])
        steps.append(dict(action=action, ok=ok, q=env.data.qpos.copy(), v=env.data.qvel.copy(),
                          xyz=env.tcp_center if mw else observation["observation"][:3].copy()))
        if terminated or truncated or (ok and mw):
            break
    if not steps or not steps[-1]["ok"]:
        raise ValueError("Upstream reference failed for " + native)
    return steps


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--traces", type=Path)
    parser.add_argument("--out", type=Path, default=OUT / "packs")
    args = parser.parse_args()
    for package, pinned in [("metaworld", "3.0.0"), ("gymnasium-robotics", "1.4.2"), ("mujoco", "3.3.7")]:
        if version(package) != pinned:
            raise ValueError(f"Use {package} {pinned} to regenerate the checked-in fixtures")
    if args.traces:
        args.traces.mkdir(exist_ok=True, parents=True)
    args.out.mkdir(exist_ok=True, parents=True)
    inventory = defaultdict(dict)
    records = []
    for family, key, native in list_tasks():
        seed = SEED
        env, obs = load_env(family, native, seed)
        try:
            model, files = assets(env, family)
            settings = snapshot(family, key, native, env, model, seed)
            files["reset.json"] = dump(settings).encode()
            inventory[family][key] = files
            suite, robot, rev, repo = SUITES[family]
            records.append(dict(id=key, native=native, family=family, suite=suite, robot=robot,
                                source=repo, sourceVersion=rev, seed=seed, hasGrip=settings["hasGrip"]))
            if args.traces:
                steps = trace(env, obs, native, family)
                (args.traces / f"{key}.json").write_text(dump(steps))
                print(key, len(steps), steps[-1]["ok"], flush=True)
        finally:
            env.close()

    # Share all common resources once per robot. All other assets are fetched
    # with their individual task, with larger shared textures stored only once.
    packages = {}
    for family, tasks in inventory.items():
        use = Counter(k for files in tasks.values() for k in files if k != "reset.json")
        shared = {}
        for key, files in tasks.items():
            for name in list(files):
                if use[name] > 1:
                    value = files.pop(name)
                    if shared.setdefault(name, value) != value:
                        raise ValueError("Shared asset has different content: " + name)
            packages[key] = pack(files)
        packages[family] = pack(shared)
    manifest = {k: dict(bytes=len(v), sha256=hashlib.sha256(v).hexdigest()) for k, v in packages.items()}
    for key, blob in packages.items():
        (args.out / (key + ".pack")).write_bytes(blob)
    (args.out / "index.json").write_text(json.dumps(
        dict(tasks=records, files=manifest), ensure_ascii=False, indent=2) + "\n")
    print(f"{len(records)} native resets, {sum(map(len, packages.values())) / 2**20:.2f} MiB")


if __name__ == "__main__":
    main()
