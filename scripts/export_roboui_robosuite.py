"""Export pinned robosuite 1.5.2 Panda practice scenes (MuJoCo 3.9.0)."""

import argparse
import random
import re
from pathlib import Path

import mujoco
import numpy as np
import robosuite as rs
from roboui_assets import assemble
from roboui_fixtures import OUT, base_state, dump

# *Single draws one of the already named tasks at random. Don't count it twice.
GOALS = {
    "Lift": ("Lift the red cube clear of the table.", "把红色方块举离桌面。"),
    "Stack": ("Stack the red cube on the green cube and release.", "将红色方块叠到绿色方块上并松开。"),
    "Door": ("Turn the handle and open the door.", "转动门把手并打开门。"),
    "NutAssembly": (
        "Fit both nuts over their matching pegs and move the hand away.",
        "把两个螺母放到对应的销钉上，移开夹爪。",
    ),
    "NutAssemblyRound": (
        "Fit the round nut onto its peg and move the hand away.",
        "把圆螺母放到对应的销钉上，移开夹爪。",
    ),
    "NutAssemblySquare": (
        "Fit the square nut onto its peg and move the hand away.",
        "把方螺母放到对应的销钉上，移开夹爪。",
    ),
    "PickPlace": (
        "Sort all four objects into their matching compartments. Move the hand away.",
        "将四个物体分放到对应的格子里，移开夹爪。",
    ),
}
for item, zh in (("Milk", "牛奶"), ("Bread", "面包"), ("Cereal", "麦片"), ("Can", "罐头")):
    GOALS["PickPlace" + item] = (
        f"Put the {item.lower()} in the matching compartment and move the hand away.",
        f"将{zh}放入对应的格子，移开夹爪。",
    )


def create(task):
    np.random.seed(0)
    random.seed(0)
    e = rs.make(
        task,
        robots="Panda",
        env_configuration="default",
        has_renderer=False,
        has_offscreen_renderer=False,
        use_camera_obs=False,
        ignore_done=True,
        control_freq=20,
        seed=0,
    )
    e.reset()
    return e


def slug(task):
    return "suite-" + re.sub("([a-z])([A-Z])", r"\1-\2", task).lower()


def base_z(e):
    return float((e.bin1_pos if hasattr(e, "bin1_pos") else e.table_offset)[2])


def criteria(task, e, m):
    def geoms(names):
        return [m.geom(k).id for k in names]

    table = base_z(e)
    if task == "Lift":
        return {
            "kind": "lift",
            "body": e.cube_body_id,
            "z": e.model.mujoco_arena.table_offset[2] + 0.04,
        }, {"cube": e.cube_body_id}
    if task == "Door":
        return {"kind": "door", "addr": e.hinge_qpos_addr, "handle": e.door_handle_site_id}, {}
    if task == "Stack":
        pads = e.robots[0].gripper["right"].important_geoms
        return (
            {
                "kind": "stack",
                "body": e.cubeA_body_id,
                "z": table + 0.04,
                "a": geoms(e.cubeA.contact_geoms),
                "b": geoms(e.cubeB.contact_geoms),
                "left": geoms(pads["left_fingerpad"]),
                "right": geoms(pads["right_fingerpad"]),
            },
            {"cubeA": e.cubeA_body_id, "cubeB": e.cubeB_body_id},
        )
    nut = task.startswith("NutAssembly")
    items = e.nuts if nut else e.objects
    chosen = (e.nut_id if nut else e.object_id) if e.single_object_mode else None
    objects = {}
    rules = []
    for i, item in enumerate(items):
        if e.single_object_mode and chosen != i:
            continue
        body = e.obj_body_id[item.name]
        objects[item.name] = body
        if nut:
            loc = [e.peg1_body_id, e.peg2_body_id][i]
            objects["peg" + str(i + 1)] = loc
            rules.append({"name": item.name, "body": body, "peg": loc, "z": table + 0.05})
        else:
            x, y, z = e.bin2_pos
            w, h = e.bin_size[:2] / 2
            if i in (0, 2):
                x -= w
            if i < 2:
                y -= h
            rules.append(
                {"name": item.name, "body": body, "low": [x, y, z], "high": [x + w, y + h, z + 0.1]}
            )
    assert rules
    return {"kind": "peg" if nut else "bin", "parts": rules}, objects


def record(e, task):
    r = e.robots[0]
    c = r.composite_controller.part_controllers["right"]
    m, d = e.sim.model._model, e.sim.data._data
    xml = e.model.get_xml()
    raw = mujoco.MjModel.from_xml_string(xml)
    cfg = base_state(m, d)
    for name in (
        "body_pos",
        "body_quat",
        "site_rgba",
        "geom_rgba",
        "geom_pos",
        "geom_quat",
        "mat_rgba",
        "dof_damping",
    ):
        a, b = [getattr(s, name).ravel() for s in (raw, m)]
        if not np.array_equal(a, b):
            cfg["changes"][name] = [[i, b[i]] for i in np.flatnonzero(a != b)]
    assert c.name == "OSC_POSE" and c._goal_update_mode == "achieved" and c.uncoupling
    assert c.input_ref_frame == "base" and np.allclose(c.origin_ori, np.eye(3))
    assert m.nu == 9 and e.lite_physics and not e._check_success()
    assert c.ref_name == "gripper0_right_grip_site" and m.opt.timestep == 0.002
    assert len(e.action_spec[0]) == 7
    rule, bodies = criteria(task, e, m)
    meta = {
        "id": slug(task),
        "family": "suite",
        "suite": "robosuite",
        "native": task + "/Panda",
        "robot": "Franka Panda",
        "source": "ARISE-Initiative/robosuite",
        "sourceVersion": "1.5.2 · 5ce6643",
        "hasGrip": True,
        "rotation": True,
        "seed": 0,
        "successMode": "final",
        "runtime": "runtime-390",
    }
    cfg.update(
        meta,
        xml="world.xml",
        rule=rule,
        table=base_z(e),
        dt=m.opt.timestep,
        target=None,
        arm0=c.initial_joint,
        rotation0=c.goal_ori.ravel(),
        kp=c.kp,
        kd=c.kd,
        scale=c.output_max,
        fingers=["gripper0_right_leftfinger", "gripper0_right_rightfinger"],
        hand="gripper0_right_eef",
        tcp=c.ref_name,
        joints=[m.joint(i).name for i in range(7)],
        steps=int(e.control_timestep / e.model_timestep),
        speed=r.gripper["right"].speed,
        bodies=bodies,
        camera=m.camera("agentview").id,
    )
    assert cfg["steps"] == 25
    en, zh = GOALS[task]
    label = {"en": en, "zh": zh, "object": next(iter(bodies), "handle")}
    return {"xml": xml, "cfg": cfg, "meta": meta, "label": label}


def trajectory(e, cfg):
    d = e.sim.data._data

    def state():
        return {
            "q": d.qpos.copy(),
            "v": d.qvel.copy(),
            "xyz": d.site(cfg["tcp"]).xpos.copy(),
            "u": d.ctrl.copy(),
            "hit": bool(e._check_success()),
        }

    rows = [state()]
    for a, n in [
        ([0, 0, 0, 0, 0, 0, -1], 6),
        ([0.37, 0.13, -0.42, 0, 0, 0, -1], 7),
        ([0, 0, 0, 0, 0, 0.12, 1], 7),
        ([0.17, -0.2, 0.35, 0.065, -0.02, 0, -1], 8),
    ]:
        for i in range(n):
            e.step(np.asarray(a))
            rows.append(dict(action=a, **state()))
    return rows


def export(snaps, traces):
    assert rs.__version__ == "1.5.2" and mujoco.__version__ == "3.9.0"
    snaps.mkdir(exist_ok=True, parents=True)
    if traces:
        traces.mkdir(exist_ok=True, parents=True)
    for task in GOALS:
        e = create(task)
        try:
            x = record(e, task)
            key = slug(task) + ".json"
            (snaps / key).write_text(dump(x))
            if traces:
                (traces / key).write_text(dump(trajectory(e, x["cfg"])))
            print(task, flush=True)
        finally:
            e.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshots", type=Path, required=True)
    parser.add_argument("--traces", type=Path)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--package-only", action="store_true")
    args = parser.parse_args()
    if not args.package_only:
        export(args.snapshots, args.traces)
    assemble(args.snapshots, args.out, "suite", [slug(t) for t in GOALS])
