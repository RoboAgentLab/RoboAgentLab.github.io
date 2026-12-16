"""Export pinned initial conditions, simulation models, visual assets and parity fixtures.

Usage and exact revisions in README.md. Run with MuJoCo 3.17.0, matching the WASM.
"""
import argparse
from collections import defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re

import mujoco as mj
import numpy as np

from piano import MEDIA, piano

OUT = MEDIA / "benchmarks"
CHECKS = Path(__file__).with_name("fixtures")
SEED = 0


def plain(v):
    if isinstance(v, np.ndarray):
        return v.tolist()
    if isinstance(v, np.generic):
        return v.item()
    raise ValueError(repr(v))


def dump(path, obj):
    buf = json.dumps(obj, separators=(",", ":"), default=plain, allow_nan=False).encode()
    path.write_bytes(gzip.compress(buf, compresslevel=8, mtime=0) if path.suffix == ".gz" else buf)


def save(key, m, d, meta, shared=None):
    state = {name: getattr(d, name) for name in ("qpos", "qvel", "ctrl", "act", "qacc_warmstart",
                                                 "mocap_pos", "mocap_quat", "time", "eq_active")}
    src = shared or key
    meta.update(id=key, start=state, model=src, bodies=[m.body(i).name for i in range(m.nbody)],
                timestep=m.opt.timestep, version=mj.__version__, control=m.actuator_ctrlrange,
                controls=[m.actuator(i).name for i in range(m.nu)])
    # No textures in the solver. Do not simplify any collision geometry.
    m.tex_data.fill(0)
    buf = np.empty(mj.mj_sizeModel(m), dtype=np.uint8)
    mj.mj_saveModel(m, None, buf)
    if not shared or not (OUT / (src+".mjb.gz")).is_file() or src not in written:
        packed = gzip.compress(buf, compresslevel=8, mtime=0)
        (OUT / (src+".mjb.gz")).write_bytes(packed)
        written[src] = hashlib.sha256(buf).digest()
        print(src, len(packed)//1024, "KiB", m.nq, "qpos", m.nu, "ctrl", flush=True)
    else:
        assert written[src] == hashlib.sha256(buf).digest(), f"model drift {src}"
    dump(OUT / (key+".json.gz"), meta)


written = {}
meshes = defaultdict(dict)


def visuals(m, family, prepare=None):
    geoms = []
    for i in range(m.ngeom):
        group, typ, body, mid = map(int, [m.geom_group[i], m.geom_type[i], m.geom_bodyid[i], m.geom_matid[i]])
        mat = m.mat(mid).name if mid >= 0 else ""
        color = m.mat_rgba[mid] if mid >= 0 else m.geom_rgba[i]
        if m.geom(i).name.endswith("object_hidden") or typ == 0:
            continue
        if group > 2 or (family == "piano" and body in range(1, 115)):
            continue
        if color[3] < .001 and m.geom(i).name != "target":
            continue
        obj = dict(id=body, name=m.geom(i).name, material=mat, color=color.astype(float).round(4),
                   type=typ, size=m.geom_size[i], pos=m.geom_pos[i], quat=m.geom_quat[i])
        if prepare and prepare(m,i,obj):
            geoms.append(obj)
            continue
        if typ == 7:
            mesh = int(m.geom_dataid[i])
            a, b = int(m.mesh_vertadr[mesh]), int(m.mesh_faceadr[mesh])
            pts = m.mesh_vert[a:a+m.mesh_vertnum[mesh]]
            faces = m.mesh_face[b:b+m.mesh_facenum[mesh]]
            tag = hashlib.sha256(pts.tobytes()+faces.tobytes()).hexdigest()[:16]
            if tag not in meshes[family]:
                if family == "dexjoco":
                    # Franka OBJ parts have repeated vertices along almost
                    # every edge. Decimating separate triangles creates holes.
                    _, which, remap = np.unique(pts.round(7), axis=0,
                                                return_index=True, return_inverse=True)
                    pts = pts[which]
                    faces = remap[faces].astype(np.int32)
                    faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2])
                                  & (faces[:, 2] != faces[:, 0])]
                if len(faces) > 3600:
                    import fast_simplification
                    pts, faces = fast_simplification.simplify(pts.copy(), faces.copy(), target_count=3600)
                meshes[family][tag] = dict(p=np.rint(pts.reshape(-1)*1e5).astype(int), t=faces.reshape(-1))
            obj["mesh"] = tag
        geoms.append(obj)
    return geoms


def compact_model(m, path):
    # Three uses the original visual transforms. The WASM solver needs only
    # collision meshes. Carry over the changes made by reset after compilation.
    spec = mj.MjSpec.from_file(str(path))
    spec.compiler.discardvisual = True
    other = spec.compile()
    for f in ("nbody", "njnt", "nsite", "nu", "nsensor", "nv", "nq", "ntendon"):
        assert getattr(m, f) == getattr(other, f), (path, f)
    for f in ("body_mass", "body_inertia", "body_ipos", "body_iquat", "jnt_axis", "jnt_range",
              "dof_armature", "actuator_trnid", "actuator_trntype", "sensor_adr"):
        np.testing.assert_allclose(getattr(other, f), getattr(m, f), atol=1e-9, err_msg=f)
    for f in ("body_pos", "body_quat", "site_pos", "site_quat", "actuator_gainprm",
              "actuator_biasprm", "dof_damping", "qpos0", "actuator_ctrlrange"):
        getattr(other, f)[:] = getattr(m, f)
    return other


def gym_model(key, native, seed=SEED):
    import gymnasium as gym
    import gymnasium_robotics  # noqa F401
    env = gym.make(native)
    obs, _ = env.reset(seed=seed)
    g = env.unwrapped
    m, d = g.model, g.data
    shadow = key.startswith("shadow-")
    kind = key.split("-")[1]
    offset = 2 if shadow else m.nu-22
    hand = dict(side="right", order=list(range(offset, m.nu)), groups=[3, 3, 3, 4, 5] if shadow else [4, 4, 4, 5, 5],
                wrist=[dict(id=i, axis=m.actuator(i).name.split("A_")[1],
                            linear=m.jnt_type[m.actuator_trnid[i, 0]] == mj.mjtJoint.mjJNT_SLIDE)
                       for i in range(offset)])
    meta = dict(suite="shadow" if shadow else "adroit", native=native, seed=seed,
                hands=[hand], budget=env.spec.max_episode_steps, frames=g.n_substeps if shadow else g.frame_skip,
                geoms=visuals(m, "shadow"), family="shadow")
    if shadow:
        assert not g.relative_control
        assert not g._is_success(obs["achieved_goal"], g.goal)
        meta.update(goal=g.goal, distance=g.distance_threshold)
        if kind == "reach":
            from gymnasium_robotics.envs.shadow_dexterous_hand.reach import FINGERTIP_SITE_NAMES
            meta.update(tips=[m.site(name).id for name in FINGERTIP_SITE_NAMES])
        else:
            meta.update(rotation=g.rotation_threshold, ignoreZ=g.ignore_z_target_rotation,
                        position=g.target_position != "ignore", object=int(m.joint("object:joint").qposadr[0]),
                        phantom=m.body("target").id)
    else:
        meta.update(ref={k: v for k, v in vars(g).items() if (k.endswith("_id") and k != "camera_id")
                         or k in ("door_hinge_addrs", "tar_length", "pen_length")})
        if kind == "relocate":
            meta["goal"] = d.site_xpos[g.target_obj_site_id].copy()
        np.testing.assert_allclose(g.act_mean, m.actuator_ctrlrange.mean(axis=1))
        np.testing.assert_allclose(g.act_rng, np.diff(m.actuator_ctrlrange, axis=1).ravel()/2)
    sensors = getattr(g, "_touch_sensor_id", None)
    if sensors is None:
        sensors = np.flatnonzero(m.sensor_type == mj.mjtSensor.mjSENS_TOUCH)
    meta["sensors"] = [dict(name=re.sub(r"^(?:robot0:)?(?:ST_Tch_|TS_)", "", m.sensor(i).name),
                            at=int(m.sensor_adr[i])) for i in sensors]
    # In the original viewer the target body is placed immediately before
    # rendering. Render it as a ghost in Three, leaving simulated state intact.
    shared = "shadow-"+kind if shadow and kind != "reach" else None
    save(key, compact_model(m, g.fullpath), d, meta, shared)
    # An independent test compares native Python steps to WASM and checks scoring.
    checks = []
    for angle in [0, .04, -.05, .08, 0]:
        action = np.full(m.nu, angle, dtype=np.float64)
        obs, reward, _, _, info = env.step(action)
        check = dict(angle=angle, qpos=d.qpos.copy(), success=bool(info.get("is_success", info.get("success"))))
        if shadow:
            assert "is_success" in info
            achieved = obs["achieved_goal"]
            check["measure"] = ([np.linalg.norm(achieved - g.goal)] if kind == "reach"
                                else g._goal_distance(achieved, g.goal))
        else:
            assert "success" in info
        checks.append(check)
    dump(CHECKS / (key+".json.gz"), checks)
    env.close()


def farama():
    for name in ("Door", "Pen", "Hammer", "Relocate"):
        gym_model("adroit-"+name.lower(), "AdroitHand"+name+"Sparse-v2")
    gym_model("shadow-reach", "HandReach-v3")
    for shape, modes in [("Block", ["RotateZ", "RotateParallel", "RotateXYZ", ""]),
                         ("Egg", ["Rotate", ""]), ("Pen", ["Rotate", ""])]:
        for mode in modes:
            gym_model("shadow-"+shape.lower()+("-"+mode.lower() if mode else ""),
                      "HandManipulate"+shape+mode+"_ContinuousTouchSensors-v1")


def bench(usd):
    m, d, meta = piano(usd)
    meta.update(family="piano", suite="bench2dex", native="79_bimanual_piano_melody", geoms=visuals(m, "piano"),
                ranges=m.jnt_range[meta["hands"][0]["order"]], frames=1)
    save("bench2dex-79", m, d, meta)


if __name__ == "__main__":
    assert mj.__version__ == "3.17.0"
    OUT.mkdir(exist_ok=True, parents=True)
    CHECKS.mkdir(exist_ok=True)
    parser = argparse.ArgumentParser()
    parser.add_argument("--gym", action="store_true")
    parser.add_argument("--piano-usd", type=Path)
    opts = parser.parse_args()
    if opts.piano_usd:
        bench(opts.piano_usd)
    if opts.gym:
        farama()
    for group, shapes in meshes.items():
        dump(OUT / (group+"-visuals.json.gz"), shapes)
