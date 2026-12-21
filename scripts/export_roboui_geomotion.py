"""Freeze GeoMotion's Panda scenes with the upstream protocol state intact.

Use the simulator from uooon/LIBERO-GeoMotion at 6b294c8 and its constraints.
The exporter only needs the ControlEnv camera parameters, not rendered images.
"""
import argparse
from contextlib import closing
import gzip
import tempfile
from unittest.mock import patch
from pathlib import Path
import json
import random
from geomotion.runtime import configure

configure()  # Set the renderer before importing MuJoCo or LIBERO.

import numpy as np
import mujoco
import robosuite
from roboui_fixtures import OUT, base_state, dump
from roboui_assets import assemble

FAMILY = "geomotion"


def snapshot(w, task):
    e = w.env
    r, spec = e.robots[0], e.rp_spec
    c = r.controller
    m, d = e.sim.model._model, e.sim.data._data
    assert spec["id"] == task["id"] and spec["name"] == task["name"]
    assert not w.check_success() and not e._rp_safety_events and not e._rp_violation and not e._rp_passed
    assert e._rp_since is None and e._rp_last_time == d.time
    assert e.control_freq == 20 and np.isclose(m.opt.timestep, .002) and m.nu == 9
    assert c.name == "OSC_POSE" and c.uncoupling and c.interpolator_ori is None
    assert np.allclose(c.output_max, [.05] * 3 + [.5] * 3)
    assert list(r._ref_joint_pos_indexes) == list(r._ref_joint_vel_indexes) == list(range(7))
    assert list(r._ref_joint_actuator_indexes) == list(range(7))
    assert list(r._ref_joint_gripper_actuator_indexes) == [7, 8]
    # The single-threaded WASM compiler cannot start a thread pool.
    xml = e.model.get_xml().replace('<compiler ', '<compiler usethread="false" ')
    raw = mujoco.MjModel.from_xml_string(xml)
    cfg = base_state(m, d)
    for field in ("body_pos", "body_quat", "site_rgba", "geom_rgba", "geom_pos", "geom_quat", "mat_rgba", "dof_damping"):
        a, b = (getattr(x, field).ravel() for x in (raw, m))
        if not np.array_equal(a, b):
            cfg["changes"][field] = [[i, b[i]] for i in np.flatnonzero(a != b)]
    if not c.new_update:
        cfg["cachedOSC"] = dict(p=c.ee_pos, R=c.ee_ori_mat.ravel(), q=c.joint_pos, v=c.joint_vel,
                                J=c.J_full, M=c.mass_matrix, twist=np.r_[c.ee_pos_vel, c.ee_ori_vel])
    bodies = {k: int(e.obj_body_id[k]) for k in e.objects_dict}
    keys = ("goals", "closed_joint_max_velocity", "gate", "slide_only", "protected_objects")
    process = {k: spec[k] for k in keys if k in spec}
    process["x0"] = e._rp_previous_x
    process["closed"] = [[m.joint(k).qposadr[0], m.joint(k).dofadr[0], tol]
                         for k, tol in spec.get("closed_joints", {}).items()]
    process["vel"] = {k: m.joint(obj.joints[-1]).dofadr[0] for k, obj in e.objects_dict.items()}

    def geoms(names):
        return sorted({int(m.geom(s).id) for s in names})
    process["robot"] = geoms([*r.robot_model.contact_geoms, *r.gripper.contact_geoms])
    process["collision"] = {k: geoms(obj.contact_geoms) for k, obj in e.objects_dict.items()}
    for k, goal in process["goals"].items():
        assert k in bodies and process["collision"][k]
        if "containment" in goal:
            from scipy.spatial.transform import Rotation
            q = goal["containment"]["quaternion_wxyz"]
            goal["containment"]["frame"] = Rotation.from_quat([*q[1:], q[0]]).as_matrix().ravel()
        goal["support"] = geoms(goal.get("required_support_geoms", []))
    rules = []
    for op, k, *rest in e.parsed_problem["goal_state"]:
        assert op in {"rpplaced", "rpclosed", "rpthrough", "rpsliding", "rppreserved"}
        rules.append(dict(op=op, argument=k, body=int(e.obj_body_id[k]), destination=next(iter(rest), None)))
    assert rules[0]["op"] == "rpplaced"
    meta = dict(id=f"geo-{task['id']:02d}", family=FAMILY, suite="LIBERO-GeoMotion",
                native="libero_rp/" + task["name"], robot="Franka Panda",
                source="uooon/LIBERO-GeoMotion", sourceVersion="6b294c8 · robosuite 1.4.1",
                runtime="runtime-370", hasGrip=True, rotation=True, seed=0, successMode="terminal",
                maxSteps=4000, process=spec["family"])
    cfg.update(meta, rules=rules, rp=process, xml="world.xml", target=None, dt=m.opt.timestep,
               arm0=c.initial_joint, rotation0=c.goal_ori.ravel(), kp=c.kp, kd=c.kd, scale=c.output_max,
               fingers=["gripper0_leftfinger", "gripper0_rightfinger"], hand="gripper0_eef", tcp=c.eef_name,
               joints=[m.joint(i).name for i in range(7)], steps=25, grip0=float(r.gripper.current_action[0]),
               speed=r.gripper.speed, bodies=bodies, table=e.workspace_offset[2], camera=m.camera("agentview").id)
    label = dict(object=rules[0]["argument"], en=task["language"].capitalize().rstrip(".") + ".", zh=spec["label_zh"])
    return dict(xml=xml, cfg=cfg, meta=meta, label=label)


def initial_states(self, i):
    """Load only the numeric initial-state array using torch's restricted loader."""
    import torch
    from libero_rotation_planning.benchmark import ROOT
    path = ROOT / "init_files" / self.name / self.tasks[i].init_states_file
    if np.lib.NumpyVersion(np.__version__) >= "2.0.0":
        reconstruct = np._core.multiarray._reconstruct
    else:
        reconstruct = np.core.multiarray._reconstruct
    allowed = [(reconstruct, "numpy.core.multiarray._reconstruct"),
               (reconstruct, "numpy._core.multiarray._reconstruct"), np.ndarray, np.dtype,
               type(np.dtype("float64")), type(np.dtype("float32"))]
    with torch.serialization.safe_globals(allowed):
        data = torch.load(path, weights_only=True, map_location="cpu")
    array = np.asarray(data, dtype=np.float64)
    if array.ndim != 2 or not np.isfinite(array).all():
        raise ValueError(f"Invalid initial states in {path}")
    return array


def reference(w, info, out):
    """Export offline judge inputs and native actions, separate from public assets."""
    import h5py
    from geomotion.runtime import RESOURCES
    dataset = RESOURCES / "expert_reference" / info["files"]["dataset"]["path"]
    with h5py.File(dataset, "r") as f:
        actions = f["data/demo_0/actions"][:]
        first = f["data/demo_0/states"][0]
    assert actions.shape[1:] == (7,) and len(actions) <= 4000
    np.testing.assert_allclose(first, w.sim.get_state().flatten(), rtol=0, atol=1.e-12)
    e = w.env
    d = e.sim.data._data
    bodies = {k: int(e.obj_body_id[k]) for k in e.objects_dict}
    tcp = e.robots[0].controller.eef_name

    def frame():
        ok = bool(w.check_success())
        return dict(t=float(d.time), q=d.qpos.copy(), v=d.qvel.copy(), u=d.ctrl.copy(),
                    xyz=d.site(tcp).xpos.copy(), bodies={k: np.r_[d.xpos[i], d.xmat[i]] for k, i in bodies.items()},
                    contacts=[[int(c.geom1), int(c.geom2), float(c.dist)] for c in d.contact],
                    terms=[bool(e._eval_predicate(s)) for s in e.parsed_problem["goal_state"]], ok=ok)

    frames = [frame()]
    for action in actions:
        w.step(action)
        frames.append(frame())
        if frames[-1]["ok"]:
            break
    if not frames[-1]["ok"]:
        raise ValueError(f"Native trajectory did not solve task {info['id']}")
    result = dict(id=info["id"], actions=actions[:len(frames) - 1], frames=frames)
    out.write_bytes(gzip.compress(dump(result).encode(), compresslevel=2, mtime=0))


def export(out, fixtures):
    import geomotion
    import geomotion.runtime as rt
    from libero_rotation_planning.benchmark import LIBERO_RP
    from libero.libero import envs
    from libero.libero.envs.env_wrapper import ControlEnv
    from export_roboui_libero import trace

    assert geomotion.__version__ == "0.3.0"
    assert mujoco.__version__ == "3.7.0" and robosuite.__version__ == "1.4.1"
    proto = rt.evaluation_protocol()
    assert proto["task_ids"] == list(range(36)) and proto["initial_state_indices"] == [0]
    assert proto["control_frequency_hz"] == 20 and proto["max_episode_steps"] == 4000
    groups = json.loads((rt.RESOURCES / "task_families.json").read_text())
    assert len(groups) == 9 and sorted(i for g in groups for i in g["task_ids"]) == proto["task_ids"]
    refs = {r["id"]: r for r in rt.reference_manifest()["references"]}
    assert set(refs) == {0, 4, 8, 26, 28, 34}

    def create(i):
        np.random.seed(0)
        random.seed(0)
        return geomotion.make_env(i, seed=0, camera_obs=False)[0]

    out.mkdir(exist_ok=True, parents=True)
    if fixtures:
        from roboui_qa.geomotion_cases import predicate_cases
        for directory in ("ref", "traces", "pred"):
            (fixtures / directory).mkdir(exist_ok=True, parents=True)
    ids = []
    # The render wrapper forces an OpenGL context even when camera_obs=False.
    # Use its base class for this export. The model still includes both cameras.
    with (patch.object(envs, "OffScreenRenderEnv", ControlEnv),
          patch.object(LIBERO_RP, "get_task_init_states", initial_states),
          tempfile.TemporaryDirectory() as temp):
        for i, task in enumerate(rt.task_manifest()):
            assert i == task["id"]
            key = f"geo-{i:02d}"
            group, = [g for g in groups if i in g["task_ids"]]
            with closing(create(i)) as w:
                row = snapshot(w, task)
                row["meta"].update(series=group["name"], seriesZh=group["name_zh"])
                assert row["meta"]["id"] == key
                (Path(temp) / (key+".json")).write_text(dump(row))
                ids.append(key)
                if fixtures:
                    cases = predicate_cases(w.env, row["cfg"])
                    (fixtures / "pred" / f"{key}.json").write_text(dump(cases))
                    trace(w, row["cfg"], fixtures / "traces")
            if fixtures and i in refs:
                with closing(create(i)) as w:
                    reference(w, refs[i], fixtures / "ref" / f"{i:02d}.json.gz")
        assert len(ids) == 36
        assemble(Path(temp), out, FAMILY, ids)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--fixtures", type=Path, help="Private native QA traces, outside the website")
    args = parser.parse_args()
    export(args.out, args.fixtures)
