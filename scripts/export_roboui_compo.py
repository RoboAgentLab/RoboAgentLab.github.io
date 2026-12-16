"""CompoSuite 1fa36f6, 4 robots × 4 objects × 4 obstacles × 4 tasks.

Use the suite's OSC_POSE option and sparse reward at 20 Hz. The browser
freezes on the first Success flag. Respect early termination
when the object rises too far in Push. Mark practice after the normal 500 step horizon.
"""

import argparse
import itertools
import random
from pathlib import Path

import composuite
import mujoco
import numpy as np
import robosuite as rs
from composuite.env.main import (
    AVAILABLE_OBJECTS, AVAILABLE_OBSTACLES, AVAILABLE_ROBOTS, AVAILABLE_TASKS,
)
from roboui_assets import assemble
from roboui_fixtures import OUT, base_state, dump

NAMES = [
    "_".join(row) for row in itertools.product(
        AVAILABLE_ROBOTS, AVAILABLE_OBJECTS,
        [x for x in AVAILABLE_OBSTACLES if x is not None], AVAILABLE_TASKS
    )
]
OBJECTS = {
    "Box": ("box", "方块"),
    "Dumbbell": ("dumbbell", "哑铃"),
    "Plate": ("plate", "盘子"),
    "Hollowbox": ("hollow box", "空心盒"),
}


def key_for(name):
    return "compo-" + name.lower().replace("_", "-")


def create(name, practice=True):
    np.random.seed(0)
    random.seed(0)
    wrapped = composuite.make(
        *name.split("_"), controller="osc_pose", reward_shaping=False, ignore_done=practice
    )
    wrapped.reset()
    return wrapped.env


def goal(env, kind, obj_name):
    obj, cn = OBJECTS[obj_name]
    rule = dict(kind=kind, body=env.obj_body_id, label=obj)
    if kind == "Push":
        en = f"Push the {obj} to the goal without lifting it."
        zh = f"将{cn}推至目标位置，不能抬起过高。"
        rule.update(xy=env.sim.model.body_pos[env.goal_body_id][:2], floor=env.bin2_pos[2])
        return rule, en, zh, obj
    if kind == "PickPlace":
        en = f"Move the {obj} into the second bin. Keep the gripper near it."
        zh = f"将{cn}移到第二个箱子里，夹爪保持靠近。"
        x, y, z = env.bin2_pos
        w, h = env.bin2_size[:2]
        lo, hi = [x - w, y - h, z], [x + w, y + h, z + 0.1]
    elif kind == "Shelf":
        en = f"Place the {obj} inside the shelf."
        zh = f"将{cn}放入置物架。"
        x, y, z = env.shelf_pos
        z += env.shelf_z_offset
        lo = [x - env.shelf_x_size, y - env.shelf_y_size * 2 * 0.75, z]
        hi = [x + env.shelf_x_size, y, z + 0.15]
    else:
        assert kind == "Trashcan"
        en = f"Drop the {obj} into the trashcan. Leave the gripper outside."
        zh = f"将{cn}投入垃圾桶，夹爪要留在桶外。"
        x, y, z = env.trashcan_pos
        z += env.trashcan_z_offset
        w, h = env.trashcan_x_size, env.trashcan_y_size
        lo, hi = [x - w, y - h, z], [x + w, y + h, z + 0.1]
    rule.update(lo=lo, hi=hi)
    return rule, en, zh, obj


def snapshot(env, name):
    m, d = env.sim.model._model, env.sim.data._data
    r = env.robots[0]
    c = r.controller
    cfg = base_state(m, d)
    xml = env.model.get_xml()
    raw = mujoco.MjModel.from_xml_string(xml)
    for field in (
        "body_pos",
        "body_quat",
        "site_rgba",
        "geom_rgba",
        "geom_pos",
        "geom_quat",
        "mat_rgba",
        "dof_damping",
    ):
        a, b = (getattr(s, field).ravel() for s in (raw, m))
        if not np.array_equal(a, b):
            cfg["changes"][field] = [[i, b[i]] for i in np.flatnonzero(a != b)]
    offset = int(r._ref_joint_pos_indexes[0])
    assert (
        list(r._ref_joint_pos_indexes)
        == list(r._ref_joint_vel_indexes)
        == list(range(offset, offset + 7))
    )
    assert list(r._ref_gripper_joint_pos_indexes) == [offset + 7, offset + 8]
    assert list(r._ref_joint_actuator_indexes) == list(range(7))
    assert list(r._ref_joint_gripper_actuator_indexes) == [7, 8]
    assert c.name == "OSC_POSE" and c.uncoupling and c.interpolator_ori is None
    assert m.nu == 9 and env.action_dim == 7 and np.allclose(c.output_max, [0.05] * 3 + [0.5] * 3)
    assert m.camera("robot0_eye_in_hand").id >= 0
    assert not env._check_success()
    assert c.eef_name == m.site(r.eef_site_id).name
    assert type(r.gripper).__name__ == "RethinkGripper"
    assert [int(m.actuator_trnid[i][0]) for i in (7, 8)] == [8, 7]
    assert np.array_equal(m.actuator_ctrlrange[7], -m.actuator_ctrlrange[8][::-1])
    assert m.joint(7).name.endswith("l_finger_joint")
    assert env.horizon == 500
    robot, item, _, kind = name.split("_")
    rule, en, zh, obj = goal(env, kind, item)
    meta = {
        "id": key_for(name),
        "family": "compo",
        "suite": "CompoSuite",
        "native": name,
        "robot": {"Panda": "Franka Panda", "IIWA": "KUKA IIWA",
                  "Jaco": "Kinova Jaco", "Kinova3": "Kinova Gen3"}[robot],
        "source": "Lifelong-ML/CompoSuite",
        "sourceVersion": "1fa36f6 · robosuite 1.4.1 · OSC_POSE · sparse",
        "hasGrip": True,
        "rotation": True,
        "seed": 0,
        "successMode": "first-hit",
        "maxSteps": env.horizon,
    }
    cfg.update(
        meta,
        xml="world.xml",
        rule=rule,
        table=env.bin2_pos[2],
        gripRange=m.actuator_ctrlrange[7],
        dt=m.opt.timestep,
        target=None,
        arm0=c.initial_joint,
        rotation0=c.goal_ori.ravel(),
        kp=c.kp,
        kd=c.kd,
        scale=c.output_max,
        fingers=["gripper0_l_finger", "gripper0_r_finger"],
        hand="gripper0_eef",
        tcp=c.eef_name,
        joints=[m.joint(i).name for i in range(offset, offset + 7)],
        armOffset=offset,
        steps=int(env.control_timestep / env.model_timestep),
        speed=r.gripper.speed,
        bodies={item.lower(): env.obj_body_id},
        camera=m.camera("frontview").id,
    )
    assert cfg["steps"] == 25
    return {"xml": xml, "cfg": cfg, "meta": meta, "label": {"en": en, "zh": zh, "object": obj}}


def trace(env, cfg):
    d = env.sim.data._data

    def state():
        return {
            "q": d.qpos.copy(),
            "u": d.ctrl.copy(),
            "xyz": d.site(cfg["tcp"]).xpos.copy(),
            "time": d.time,
            "hit": bool(env._check_success()),
        }

    rows = [state()]
    for action, n in [
        ([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0], 5),
        ([0.25, -0.18, -0.36, 0, 0, 0, -1], 7),
        ([0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 1.0], 6),
        ([0.12, 0.23, 0.45, -0.03, 0.04, 0, -1], 6),
    ]:
        for _ in range(n):
            _, reward, done, info = env.step(np.asarray(action))
            rows.append(dict(action=action, done=bool(done), reward=reward, **state()))
            assert bool(info["Success"]) == rows[-1]["hit"]
            if done or info["Success"]:
                return rows
    return rows


def export(snaps, traces):
    assert rs.__version__ == "1.4.1" and mujoco.__version__ == "3.2.3"
    snaps.mkdir(exist_ok=True, parents=True)
    if traces:
        traces.mkdir(exist_ok=True, parents=True)
    assert len(set(NAMES)) == 256
    for name in NAMES:
        key = key_for(name)
        env = create(name)
        try:
            scene = snapshot(env, name)
            (snaps / (key + ".json")).write_text(dump(scene))
            if traces:
                (traces / (key + ".json")).write_text(dump(trace(env, scene["cfg"])))
            print(key, flush=True)
        finally:
            env.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--traces", type=Path)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--package-only", action="store_true")
    args = ap.parse_args()
    if not args.package_only:
        export(args.snapshots, args.traces)
    assemble(args.snapshots, args.out, "compo", [key_for(n) for n in NAMES])
