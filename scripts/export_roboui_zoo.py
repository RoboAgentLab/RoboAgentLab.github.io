"""Export the 12 upstream task IDs at robosuite-task-zoo 74eab7f.

Select the official OSC_POSE controller explicitly. The default controller for
this release of robosuite is joint velocity. Keep one Panda configuration.
"""

import argparse
import random
from pathlib import Path

import mujoco
import numpy as np
import robosuite as rs
import robosuite_task_zoo  # noqa: F401
from roboui_assets import assemble
from roboui_fixtures import OUT, base_state, dump

MULTI = "MultitaskKitchenDomain-task"
GOALS = {
    "ToolUseEnv": (
        "zoo-tool",
        "Put the blue cube in the pot. You can use the L-shaped tool.",
        "把蓝色方块放进锅中。可以借助 L 形工具。",
    ),
    "HammerPlaceEnv": (
        "zoo-hammer",
        "Put the hammer in the drawer and close it.",
        "将锤子收入抽屉，再关上抽屉。",
    ),
    "KitchenEnv": (
        "zoo-kitchen",
        "Turn the stove on, put the bread in the pot, move the pot to the red serving area and turn the stove off.",
        "打开炉灶，将面包放入锅中，移锅到红色上菜区并关火。",
    ),
}
for variant in range(9):
    stove = variant in (0, 4, 6)
    closed = variant in (0, 1, 5, 7, 8)
    on = variant in (2, 6)
    off = variant in (1, 7, 8)
    en = "Put the bread in the pot. " + (
        "Place the pot on the stove." if stove else "Move the pot to the red serving area."
    )
    zh = "把面包放进锅里。" + ("将锅放到炉灶上。" if stove else "把锅移到红色上菜区。")
    if closed:
        en += " Close the drawer."
        zh += "关好抽屉。"
    if off or on:
        en += " Leave the stove " + ("on." if on else "off.")
        zh += "保持开火。" if on else "关火。"
    GOALS[MULTI + str(variant)] = ("zoo-multi-" + str(variant), en, zh)


def create(name):
    np.random.seed(0)
    random.seed(0)
    extra = {}
    if name.startswith(MULTI):
        extra["task_id"] = int(name[-1])
        name = "MultitaskKitchenDomain"
    env = rs.make(
        name,
        robots="Panda",
        has_renderer=False,
        has_offscreen_renderer=False,
        use_camera_obs=False,
        ignore_done=True,
        control_freq=20,
        controller_configs=rs.load_controller_config(default_controller="OSC_POSE"),
        **extra,
    )
    env.reset()
    return env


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
    key, en, zh = GOALS[name]
    meta = {
        "id": key,
        "family": "zoo",
        "suite": "robosuite Task Zoo",
        "native": name,
        "robot": "Franka Panda",
        "source": "ARISE-Initiative/robosuite-task-zoo",
        "sourceVersion": "74eab7f · robosuite 1.4.1",
        "hasGrip": True,
        "rotation": True,
        "seed": 0,
        "successMode": "terminal",
    }
    if name == "HammerPlaceEnv":
        rule = {"kind": "drawer", "body": env.sorting_object_id, "drawer": env.cabinet_qpos_addrs}
        obj = "hammer"
    else:
        tool = name == "ToolUseEnv"
        obj = "cube" if tool else "bread"
        food = env.cube if tool else env.bread_ingredient
        rule = {
            "kind": "tool" if tool else "kitchen",
            "pot": env.pot_object_id,
            "food": m.body(food.root_body).id,
            "a": [m.geom(k).id for k in food.contact_geoms],
            "b": [m.geom(k).id for k in env.pot_object.contact_geoms],
        }
        if not tool:
            rule.update(
                variant=getattr(env, "task_id", -1),
                button=env.button_qpos_addrs[1],
                serving=env.serving_region_id,
                drawer=getattr(env, "cabinet_qpos_addrs", None),
            )
            cfg["burner"] = [m.site("Stove1_burner_on").id, rule["button"]]
    cfg.update(
        meta,
        xml="world.xml",
        rule=rule,
        table=env.table_offset[2],
        dt=m.opt.timestep,
        target=None,
        arm0=c.initial_joint,
        rotation0=c.goal_ori.ravel(),
        kp=c.kp,
        kd=c.kd,
        scale=c.output_max,
        fingers=["gripper0_leftfinger", "gripper0_rightfinger"],
        hand="gripper0_eef",
        tcp=c.eef_name,
        joints=[m.joint(i).name for i in range(offset, offset + 7)],
        armOffset=offset,
        steps=int(env.control_timestep / env.model_timestep),
        speed=r.gripper.speed,
        bodies=env.obj_body_id,
        camera=m.camera("agentview").id,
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
            "on": getattr(env, "buttons_on", {}).get(1, False),
        }

    rows = [state()]
    for action, n in [
        ([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0], 5),
        ([0.25, -0.18, -0.36, 0, 0, 0, -1], 7),
        ([0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 1.0], 6),
        ([0.12, 0.23, 0.45, -0.03, 0.04, 0, -1], 6),
    ]:
        for _ in range(n):
            _, _, done, _ = env.step(np.asarray(action))
            assert not done
            rows.append(dict(action=action, **state()))
    return rows


def export(snaps, traces):
    assert rs.__version__ == "1.4.1" and mujoco.__version__ == "3.1.6"
    snaps.mkdir(exist_ok=True, parents=True)
    if traces:
        traces.mkdir(exist_ok=True, parents=True)
    for name, (key, *_) in GOALS.items():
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
    assemble(args.snapshots, args.out, "zoo", [x[0] for x in GOALS.values()])
