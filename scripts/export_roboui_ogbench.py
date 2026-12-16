"""Export fixed resets for the OGBench 1.2.2 single-task manipulation suites."""
import argparse
from importlib.metadata import version
from pathlib import Path
import gymnasium as gym
import mujoco
import numpy as np
import ogbench
from ogbench.manipspace import mjcf_utils
from roboui_fixtures import OUT, base_state, dump, save

SEED = 42
ENVS = ("cube-single", "cube-double", "cube-triple", "cube-quadruple", "cube-octuple",
        "puzzle-3x3", "puzzle-4x4", "puzzle-4x5", "puzzle-4x6", "scene")


def variants():
    for group in ENVS:
        for task in range(1, 6):
            yield group, task, group + f"-singletask-task{task}-v0"


def snapshot(env, group, k, native):
    e = env.unwrapped
    m, d = e._model, e._data
    xml = mjcf_utils.to_string(e._mjcf_model)
    assets = mjcf_utils.get_assets(e._mjcf_model)
    base = mujoco.MjModel.from_xml_string(xml, assets=assets)
    # These gains and materials are changed in Python after model compilation.
    cfg = base_state(m, d)
    for key in ("actuator_gainprm", "actuator_biasprm", "dof_damping", "geom_rgba", "mat_rgba"):
        values = getattr(m, key).ravel()
        changed = np.flatnonzero(values != getattr(base, key).ravel())
        cfg["changes"][key] = [[int(i), float(values[i])] for i in changed]
    assert e._success_timing == "pre" and e._terminate_at_goal and not e._success
    assert list(e._arm_joint_ids) == list(e._arm_actuator_ids) == list(range(6))
    assert e._gripper_opening_joint_id == 6 and list(e._gripper_actuator_ids) == [6]
    assert np.allclose(e._T_pa.translation(), [0, 0, -.1558])
    assert np.allclose(e._T_pa.rotation().wxyz, [2**-.5, 0, 0, 2**-.5])
    cfg.update(id=f"og-{group}-{k}", family="og", native=native, sourceVersion="1.2.2",
               name=e.cur_task_info["task_name"], xml=f"{group}.xml", seed=SEED, kind=group.split("-")[0],
               steps=e._n_steps, timestep=m.opt.timestep, hasGrip=True, scale=e.action_high,
               pinch="ur5e/robotiq/pinch", attach="ur5e/attachment_site",
               joints=[m.joint(j).name for j in range(6)], hand="ur5e/robotiq/base",
               fingers=["ur5e/robotiq/left_pad", "ur5e/robotiq/right_pad"],
               workspace=e._workspace_bounds, initialButtons=[], targetButtons=[], buttonGeoms=[],
               cubes=[], target=None, maxSteps=env.spec.max_episode_steps)
    if group == "scene":
        cfg.update(slides=[e._target_drawer_pos, e._target_window_pos],
                   handles=[m.material(n+"_handle").id for n in ("drawer", "window")])
    if hasattr(e, "_cur_button_states"):
        cfg.update(initialButtons=e._cur_button_states.copy(), targetButtons=e._target_button_states.copy(),
                   buttonGeoms=[ids[0] for ids in e._button_geom_ids_list],
                   colors=[e._colors["red"], e._colors["white" if group == "scene" else "blue"]],
                   cols=getattr(e, "_num_cols", 2))
    if hasattr(e, "_cube_target_mocap_ids"):
        for i in range(e._num_cubes):
            cfg["cubes"].append(dict(qpos=int(m.joint(f"object_joint_{i}").qposadr[0]),
                                     goal=d.mocap_pos[e._cube_target_mocap_ids[i]].copy(),
                                     color=e._cube_colors[i], light=e._cube_success_colors[i],
                                     geoms=e._cube_geom_ids_list[i]))
    return {**assets, cfg["xml"]: xml.encode(), "reset.json": dump(cfg).encode()}, cfg


def oracle_states(env, cfg):
    # The synthetic states below only test the predicate in offline QA.
    # They are never part of a reset or a rollout.
    e = env.unwrapped
    d = e._data
    cases = []

    def take():
        results = e._compute_successes()
        if cfg["kind"] == "scene":
            results = [*results[0], *results[1], *results[2:]]
        cases.append(dict(q=d.qpos.copy(), v=d.qvel.copy(), buttons=getattr(e, "_cur_button_states", []).copy(),
                          ok=bool(all(results))))

    take()
    for cube in cfg["cubes"]:
        d.qpos[cube["qpos"]:cube["qpos"]+3] = cube["goal"]
    if len(cfg["targetButtons"]):
        e._cur_button_states[:] = cfg["targetButtons"]
    if cfg["kind"] == "scene":
        for index, key in enumerate(("drawer", "window")):
            d.joint(key+"_slide").qpos[0] = cfg["slides"][index]
    take()
    assert [c["ok"] for c in cases] == [False, True], cfg["id"]
    return cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT / "packs")
    parser.add_argument("--traces", type=Path)
    args = parser.parse_args()
    if args.traces:
        from roboui_qa.ogbench_trials import trial
        args.traces.mkdir(exist_ok=True, parents=True)
    assert (version("ogbench"), version("dm_control"), version("mujoco")) == ("1.2.2", "1.0.34", "3.3.7")
    records, inventory = [], {}
    # Only keep one copy of shared asset bytes while constructing the pack.
    shared = {}
    for group, k, native in variants():
        np.random.seed(SEED)
        env = gym.make(native)
        env.action_space.seed(SEED)
        env.reset(seed=SEED)
        files, cfg = snapshot(env, group, k, native)
        key = cfg["id"]
        for name, data in files.items():
            if name != "reset.json":
                if shared.setdefault(name, data) != data:
                    raise ValueError("OGBench asset collision at "+name)
                files[name] = shared[name]
        inventory[key] = files
        records.append(dict(id=key, native=native, family="og", suite="OGBench", robot="UR5e · Robotiq 2F-85",
                            source="seohongpark/ogbench", sourceVersion="1.2.2", seed=SEED, name=cfg["name"],
                            hasGrip=True, yawOnly=True, successMode="pre", maxSteps=cfg["maxSteps"]))
        if args.traces:
            trajectory = trial(env)
            (args.traces / (key + ".json")).write_text(dump(trajectory))
            env.reset(seed=SEED)
            (args.traces / (key + ".states.json")).write_text(dump(oracle_states(env, cfg)))
            print(key, len(trajectory), trajectory[-1]["accepted"], flush=True)
        env.close()
    save(args.out, {"og": inventory}, records)


if __name__ == "__main__":
    main()
