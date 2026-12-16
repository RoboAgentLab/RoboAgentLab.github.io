"""Package RoboDesk 1.0.0 from an isolated Python 3.11 environment.

Use dm_control 1.0.34 and MuJoCo 3.3.7. Optional development fixtures are
kept outside the site. They never run in the visitor's session.
"""
import argparse
from importlib.metadata import version
from pathlib import Path
import numpy as np
import robodesk

from roboui_fixtures import OUT, base_state, model_files, save, dump

FAMILY, SEED = "desk", 42
BLOCKS = ["flat_block", "upright_block", "ball"]


def target(task):
    if task.startswith("open_"):
        return task[5:]
    if task.startswith("push_"):
        return task[5:] + "_button"
    if task == "stack":
        return "upright_block"
    return next(k for k in BLOCKS if k in task)


def snapshot(env, task):
    m, d = env.physics.model.ptr, env.physics.data.ptr
    name = target(task)
    return dict(**base_state(m, d), id="desk-" + task.replace("_", "-"), native=task,
                family=FAMILY, sourceVersion="1.0.0", xml="desk.xml", seed=SEED,
                steps=10, hasGrip=True, scale=env.end_effector_scale, wristScale=env.wrist_scale,
                fingers=["panda0_leftfinger", "panda0_rightfinger"], hand="panda0_link7",
                joints=[f"panda0_joint{i}" for i in range(1, 8)],
                focus=name, target=None, objectNames=BLOCKS, limits=env.joint_bounds[:9],
                original={k: p.copy() for k, p in env.original_pos.items()},
                # RoboDesk 1.0.0 stores NumPy views for the distractor check.
                tracksOriginal=bool(np.shares_memory(env.original_pos["ball"], d.xpos)))


def save_fixtures(env, folder, record):
    """Isolated predicate tests are distinct from real action trajectories."""
    import mujoco
    m, d = env.physics.model.ptr, env.physics.data.ptr
    task = record["native"]
    cases = []

    def take():
        mujoco.mj_forward(m, d)
        ok = bool(env._get_task_reward(task, "success"))
        cases.append(dict(q=d.qpos.copy(), v=d.qvel.copy(), ok=ok))

    take()
    name = target(task)
    if task.startswith("push_"):
        d.joint(task[5:] + "_light").qpos[0] = -0.006
    elif task == "open_slide":
        d.joint("slide_joint").qpos[0] = 0.56
    elif task == "open_drawer":
        d.joint("drawer_joint").qpos[0] = -0.21
    elif task == "stack":
        d.joint(name).qpos[:3] = d.body("flat_block").xpos + [0, 0, 0.0377804]
    elif task.endswith("_off_table"):
        d.joint(name).qpos[2] = 0.59
    elif task.endswith("_in_bin"):
        d.joint(name).qpos[:3] = [0.4, 0.5, 0.3]
    elif task.endswith("_in_shelf"):
        d.joint(name).qpos[:3] = [0.31, 1.1, 0.8]
    elif task.startswith("lift_"):
        d.joint(name).qpos[2] = 0.925
    take()
    assert [c["ok"] for c in cases] == [False, True], task
    (folder / (record["id"] + ".states.json")).write_text(dump(cases))
    # A separate freshly reset simulation takes controller actions only.
    np.random.seed(SEED)
    env.reset()
    traces = []
    poses = {
        "push_green": [([-.25, .611, .905], 320), ([-.25, .611, .759], 110)],
        "push_red": [([-.45, .611, .905], 448), ([-.45, .611, .759], 110)],
        "push_blue": [([-.05, .611, .905], 192), ([-.05, .611, .759], 110)],
    }
    for pose, steps in poses.get(task, [([.18, .59, .97], 38)]):
        for _ in range(steps):
            xyz = d.site("end_effector").xpos
            act = np.r_[np.clip((pose - xyz) / env.end_effector_scale, -1, 1), 0, -1]
            env.step(act)
            traces.append(dict(action=act, xyz=xyz.copy(), q=d.qpos.copy(), v=d.qvel.copy(),
                               ok=bool(env._get_task_reward(task, "success"))))
            if env.success:
                break
        if env.success:
            break
    if task in poses:
        assert env.success, task
    (folder / (record["id"] + ".json")).write_text(dump(traces))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT / "packs")
    parser.add_argument("--traces", type=Path)
    args = parser.parse_args()
    if args.traces:
        args.traces.mkdir(exist_ok=True, parents=True)
    assert (version("robodesk"), version("dm_control"), version("mujoco")) == ("1.0.0", "1.0.34", "3.3.7")
    env = robodesk.RoboDesk(reward="success", action_repeat=1, episode_length=None)
    # Only state is needed during offline export. No Python GL context.
    env.render = lambda **kwargs: None
    files = model_files(Path(robodesk.__file__).parent / "assets", "desk.xml")
    inventory, records = {}, []
    for name in env.reward_functions:
        env.task = name
        np.random.seed(SEED)
        env.reset()
        reset = snapshot(env, name)
        key = reset["id"]
        inventory[key] = {**files, "reset.json": dump(reset).encode()}
        records.append(dict(id=key, native=name, family=FAMILY, suite="RoboDesk", robot="Franka Panda",
                            source="google-research/robodesk", sourceVersion="1.0.0", seed=SEED,
                            hasGrip=True, wristYaw=True, successMode="once"))
        if args.traces:
            save_fixtures(env, args.traces, reset)
    save(args.out, {FAMILY: inventory}, records)


if __name__ == "__main__":
    main()
