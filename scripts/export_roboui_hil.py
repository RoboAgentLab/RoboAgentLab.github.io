"""Export the two manipulation gym-hil 0.1.14 Panda tasks for Play."""

import argparse
import random
from importlib.metadata import version
from pathlib import Path
from xml.etree import ElementTree as ET

import gym_hil
import gymnasium as gym
import mujoco
import numpy as np
from gym_hil.envs import panda_arrange_boxes_gym_env as boxes
from gym_hil.envs import panda_pick_gym_env as pick
from gym_hil.wrappers.hil_wrappers import EEActionWrapper, GripperPenaltyWrapper
from roboui_assets import assemble
from roboui_fixtures import OUT, base_state, dump

TASKS = {
    "gym_hil/PandaPickCube-v0": (
        "hil-pick",
        "scene.xml",
        "Raise the cube by more than 10 cm.",
        "将方块抬高超过 10 厘米。",
    ),
    "gym_hil/PandaArrangeBoxes-v0": (
        "hil-arrange",
        "arrange_boxes_scene.xml",
        "Match each of the five blocks to its colored target.",
        "把五个方块分别移到同色目标上。",
    ),
}
SEED = 42


def create(name):
    if version("gym-hil") != "0.1.14" or mujoco.__version__ != "3.8.1":
        raise RuntimeError("Use gym-hil 0.1.14 and MuJoCo 3.8.1.")
    random.seed(SEED)
    np.random.seed(SEED)
    env = gym.make(name, render_mode="rgb_array", image_obs=False)
    env.reset(seed=SEED)
    return env


def flatten(scene):
    assets = Path(gym_hil.__file__).parent / "assets"
    root = ET.parse(assets / scene).getroot()
    include = root.find("include")
    assert include is not None and include.get("file") == "panda.xml"
    root.remove(include)
    root[:0] = list(ET.parse(assets / "panda.xml").getroot())
    if root.find("size") is None:
        ET.SubElement(root, "size")
    for el in root.findall(".//mesh[@file]"):
        path = assets / el.get("file")
        if not el.get("name"):
            el.set("name", path.stem)
        el.set("file", str(path.resolve()))
    return ET.tostring(root, encoding="unicode")


def snapshot(env, name):
    key, scene, en, zh = TASKS[name]
    single = key == "hil-pick"
    u = env.unwrapped
    m, d = u.model, u.data
    cfg = base_state(m, d)
    # All gripper equalities use model defaults. mj_resetData applies
    # those directly, avoiding the WASM binding's missing bool view.
    assert np.array_equal(cfg["state"].pop("eq_active"), m.eq_active0)
    names = ["block"] if single else ["block" + str(i + 1) for i in range(u.no_blocks)]
    targets = [] if single else ["target" + str(i + 1) for i in range(u.no_blocks)]
    assert len(names) == (1 if single else 5)
    assert u.reward_type == "sparse" and m.nmocap == 1 and u._n_substeps == 50
    assert np.array_equal(d.mocap_quat[0], [0, 1, 0, 0])
    assert np.array_equal(u._panda_dof_ids, np.arange(7))
    assert np.array_equal(u._panda_ctrl_ids, np.arange(7))
    assert u._gripper_ctrl_id == 7 and env.spec.max_episode_steps == 100
    assert np.array_equal(env.action_space.low, [-1, -1, -1, 0])
    assert np.array_equal(env.action_space.high, [1, 1, 1, 2])
    wrappers = {}
    wrap = env
    while isinstance(wrap, gym.Wrapper):
        wrappers[type(wrap)] = wrap
        wrap = wrap.env
    scale = wrappers[EEActionWrapper]._ee_step_size
    assert np.array_equal(scale, [0.025] * 3)
    limits = (pick if single else boxes)._SAMPLING_BOUNDS
    margin = 0.05 + (0 if single else u.block_range)
    sensors = lambda names: [int(m.sensor(s + "_pos").adr[0]) for s in names]
    meta = {
        "id": key,
        "family": "hil",
        "native": name,
        "suite": "gym-hil",
        "robot": "Franka Panda · Robotiq 2F-85",
        "source": "huggingface/gym-hil",
        "sourceVersion": "0.1.14",
        "hasGrip": True,
        "seed": SEED,
        "runtime": "runtime-390",
        "successMode": "terminal",
        "maxSteps": env.spec.max_episode_steps,
    }
    xml = flatten(scene)
    raw = mujoco.MjModel.from_xml_string(xml)
    for field in (
        "body_pos",
        "geom_size",
        "geom_pos",
        "dof_damping",
        "jnt_range",
        "actuator_gainprm",
        "body_inertia",
    ):
        assert np.allclose(getattr(m, field), getattr(raw, field)), field
    cfg.update(
        meta,
        xml="world.xml",
        dt=m.opt.timestep,
        steps=u._n_substeps,
        table=0.0,
        target=None,
        bodies={k: m.body(k).id for k in names + targets},
        sensors=sensors(names),
        targets=sensors(targets),
        z0=u._z_init if single else None,
        area=[limits[0] - margin, limits[1] + margin],
        penalty=wrappers[GripperPenaltyWrapper].penalty,
        scale=scale,
        low=u._cartesian_bounds[0],
        high=u._cartesian_bounds[1],
        arm0=u._home_position,
        joints=[m.joint(j).name for j in range(7)],
        hand="base",
        tcp="pinch",
        fingers=["left_silicone_pad", "right_silicone_pad"],
        wrist=m.camera("handcam_rgb").id,
        camera=m.camera("front").id,
        driver=m.joint("right_driver_joint").qposadr[0],
    )
    return {"xml": xml, "cfg": cfg, "meta": meta, "label": {"en": en, "zh": zh, "object": names[0]}}


def trace(env):
    d = env.unwrapped.data

    def state():
        return {
            "time": d.time,
            "ctrl": d.ctrl.copy(),
            "q": d.qpos.copy(),
            "target": d.mocap_pos[0].copy(),
            "xyz": d.site("pinch").xpos.copy(),
        }

    rows = [state()]
    for xyz, grip in [
        ([0, 0, 0], 1),
        ([0.4, 0, 0.3], 0),
        ([-1, -1, 1], 1),
        ([0, 0.25, 0], 2),
        ([0.5, 1, 0.25], 1),
        ([0, 0, 0], 1),
        ([-0.6, 0.1, 0], 0),
        ([1, 0, -0.5], 1),
    ] * 2:
        a = np.array([*xyz, grip], np.float32)
        _, reward, done, trunc, info = env.step(a)
        assert not done and not trunc and not info["succeed"]
        rows.append(dict(action=a, reward=reward, penalty=info["discrete_penalty"], **state()))
    return rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--traces", type=Path)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--package-only", action="store_true")
    a = ap.parse_args()
    if not a.package_only:
        a.snapshots.mkdir(exist_ok=True, parents=True)
        if a.traces:
            a.traces.mkdir(exist_ok=True, parents=True)
        for name, (key, *_) in TASKS.items():
            env = create(name)
            try:
                (a.snapshots / (key + ".json")).write_text(dump(snapshot(env, name)))
                if a.traces:
                    (a.traces / (key + ".json")).write_text(dump(trace(env)))
                print(name, flush=True)
            finally:
                env.close()
    assemble(a.snapshots, a.out, "hil", [v[0] for v in TASKS.values()])
