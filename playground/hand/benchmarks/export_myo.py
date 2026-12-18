"""Export seeded CPU MyoHand episodes and full reference traces for MuJoCo WASM."""

import re
from importlib.metadata import version

import gymnasium as gym
import mujoco as mj
import numpy as np
from myosuite.terms.base_action import sigmoid_muscle_activation

from export import CHECKS, OUT, dump, meshes, save, visuals

TASKS = {
    "KeyTurn": ("Fixed", "Random"),
    "ObjHold": ("Fixed", "Random"),
    "PenTwirl": ("Fixed", "Random"),
    "Pose": (*[f"{i}Fixed" for i in range(10)], "Fixed", "Random"),
    "Reach": ("Fixed", "Random"),
    "Reorient": ("8", "100", "ID", "OOD"),
}
SEED = 0


def reduced(u):
    # Fork the compiled spec to retain muscle paths, contacts and wrapping
    # objects. Large bone meshes are rendered separately by the viewer.
    m = u.model
    spec = u._mj_spec.copy()
    spec.compiler.discardvisual = True
    s = spec.compile()
    for field in (
        "nbody",
        "njnt",
        "nsite",
        "ntendon",
        "na",
        "nq",
        "nv",
        "nwrap",
        "neq",
        "nsensor",
    ):
        assert getattr(m, field) == getattr(s, field), field
    for field in (
        "dof_armature",
        "dof_damping",
        "body_ipos",
        "jnt_range",
        "jnt_pos",
        "jnt_axis",
        "actuator_trnid",
        "actuator_trntype",
        "actuator_gainprm",
        "actuator_biasprm",
        "actuator_lengthrange",
        "actuator_ctrlrange",
        "tendon_length0",
        "wrap_type",
        "wrap_prm",
        "qpos0",
    ):
        if hasattr(m, field):
            np.testing.assert_allclose(
                getattr(m, field), getattr(s, field), atol=1e-11, err_msg=field
            )
    # The environment changes poses, sites and object properties at reset.
    for field in (
        "site_pos",
        "site_quat",
        "body_pos",
        "body_quat",
        "body_sameframe",
        "body_mass",
        "body_iquat",
        "body_inertia",
    ):
        getattr(s, field)[:] = getattr(m, field)
    a = np.flatnonzero((m.geom_contype != 0) | (m.geom_conaffinity != 0))
    b = np.flatnonzero((s.geom_contype != 0) | (s.geom_conaffinity != 0))
    assert len(a) == len(b)
    for x, y in zip(a, b, strict=True):
        assert m.geom(x).name == s.geom(y).name
    for field in (
        "geom_bodyid",
        "geom_contype",
        "geom_conaffinity",
        "geom_friction",
        "geom_solimp",
        "geom_solref",
        "geom_margin",
        "geom_gap",
    ):
        np.testing.assert_allclose(
            getattr(m, field)[a], getattr(s, field)[b], atol=1e-10, err_msg=field
        )
    for field in (
        "geom_size",
        "geom_type",
        "geom_pos",
        "geom_quat",
        "geom_sameframe",
        "geom_aabb",
        "geom_condim",
        "geom_rbound",
    ):
        getattr(s, field)[b] = getattr(m, field)[a]
    # MyoSuite refreshes geometry-dependent fields for randomized objects.
    # Remap the BVH leaves to the compact collider indices.
    np.testing.assert_array_equal(m.body_bvhnum, s.body_bvhnum)
    refs = dict(zip(a, b, strict=True))
    for body, amount in enumerate(m.body_bvhnum):
        i, j = m.body_bvhadr[body], s.body_bvhadr[body]
        for t in range(amount):
            for field in ("bvh_aabb", "bvh_child", "bvh_depth"):
                getattr(s, field)[j + t] = getattr(m, field)[i + t]
            n = m.bvh_nodeid[i + t]
            s.bvh_nodeid[j + t] = refs[n] if n >= 0 else -1
    mj.mj_setConst(s, mj.MjData(s))
    for field in ("body_invweight0", "dof_invweight0", "dof_M0"):
        np.testing.assert_allclose(
            getattr(m, field), getattr(s, field), atol=1e-11, err_msg=field
        )
    return s


def reference(u, family):
    m = u.model
    suffix = "_r" if family in ("Pose", "Reach", "Reorient") else ""
    fingers = ["TH", "IF", "MF", "RF", "LF"]
    tips = [m.site(digit + "tip" + suffix).id for digit in fingers]
    segments = [[] for _ in tips]
    for j, s in enumerate(tips):
        body = int(m.site_bodyid[s])
        for _ in range(3 if j == 0 else 4):
            segments[j].append(body)
            body = int(m.body_parentid[body])
    palm = m.body("capitate" + suffix).id
    common = {
        "palm": palm,
        "tips": tips,
        "segments": segments,
        "tendons": m.actuator_trnid[:, 0].copy(),
        "joints": [m.joint(i).name for i in range(23)],
        "weights": u.rwd_keys_wt,
    }
    if family == "Pose":
        common.update(near=u.pose_thd, far=2 * np.pi, angles=u.target_jnt_value.copy())
        # Render the same desired joints as the native pose task.
        ghost = mj.MjData(m)
        ghost.qpos[:] = u.target_jnt_value
        mj.mj_forward(m, ghost)
        common["ghost"] = {
            "xpos": ghost.xpos.flatten(),
            "xmat": ghost.xmat.flatten(),
            "targets": ghost.site_xpos[tips].copy(),
        }
    elif family == "Reach":
        assert set(u.tip_sids) == set(tips)
        common.update(
            near=len(tips) * 0.0125,
            far=u.far_th * len(tips),
            targets=[u.target_sids[u.tip_sids.index(i)] for i in tips],
        )
    elif family == "ObjHold":
        common.update(
            obj=int(m.site_bodyid[u.object_sid]),
            site=u.object_sid,
            goal=u.goal_sid,
            near=0.010,
            far=0.300,
        )
    elif family == "KeyTurn":
        common.update(
            obj=int(m.site_bodyid[u.keyhead_sid]),
            site=u.keyhead_sid,
            near=u.goal_th,
            far=0.1,
        )
        assert u.TH_sid == tips[0] and u.IF_sid == tips[1]
    else:
        common.update(
            obj=u.obj_bid,
            ref=u.target_obj_bid,
            goal=u.eps_ball_sid,
            near=0.95,
            far=0.075,
        )
        if family == "Reorient":
            # Non-contact top and bottom markers disappear on discardvisual.
            # Their body-local offsets and reference orientation remain unchanged.
            markers = [u.obj_t_gid, u.obj_b_gid, u.tar_t_gid, u.tar_b_gid]
            np.testing.assert_array_equal(
                m.geom_bodyid[markers], [u.obj_bid] * 2 + [u.target_obj_bid] * 2
            )
            common.update(ends=m.geom_pos[markers].copy())
        else:
            common.update(sites=[u.obj_t_sid, u.obj_b_sid, u.tar_t_sid, u.tar_b_sid])
    return common


def geometry(m, ref):
    # Collision and wrap primitives are intentionally absent from the default
    # image. The viewer shows the actual bones, manipuland and target.
    def keep(model, i, obj):
        return model.geom_type[i] == 7 and (obj["id"] == 0 or model.geom_group[i] != 0)

    shapes = visuals(m, "myo", keep)
    return [
        x
        for x in shapes
        if (x.get("mesh") and x["id"] != 0)
        or x["id"] in (ref.get("obj"), ref.get("ref"))
    ]


def parity(env):
    # Integer construction lets us generate identical policy inputs in JS.
    rows = []
    u = env.unwrapped
    for step in range(env.spec.max_episode_steps):
        values = np.array(
            [
                ((step * 37 + j * 71 + step * j * 13) % 501 - 200) / 1000
                for j in range(39)
            ]
        )
        _, reward, terminated, truncated, info = env.step(values)
        data = u.data
        r = info["rwd_dict"]
        rows.append(
            {
                "q": data.qpos.round(10).tolist(),
                "a": data.act.round(10).tolist(),
                "reward": reward,
                "solved": bool(r["solved"]),
                "done": bool(terminated),
                "truncated": bool(truncated),
                "sparse": float(r["sparse"]),
            }
        )
        if terminated or truncated:
            break
    return rows


def excitation_table():
    # Browser sliders use hundredths. The parity stress test uses thousandths.
    inputs = np.arange(-1000, 1001, dtype=np.float64) / 1000
    dump(OUT / "myo-excitation.json.gz", sigmoid_muscle_activation(inputs, np))


def main():
    assert mj.__version__ == "3.17.0"
    assert version("myosuite") == "3.1.0" and version("myo-sim") == "0.2.5"
    excitation_table()
    table, checks = {}, {}
    for family, variants in TASKS.items():
        for variant in variants:
            native = "myoHand" + family + variant + "-v0"
            key = (
                re.sub(r"(?<!^)(?=[A-Z][a-z])", "-", family).lower()
                + "-"
                + (
                    variant[0]
                    if variant[0].isdigit() and variant.endswith("Fixed")
                    else variant.lower()
                )
            )
            env = gym.make(native)
            try:
                env.reset(seed=SEED)
                u = env.unwrapped
                assert u.model.nu == u.model.na == 39 and u.normalize_act
                assert np.all(u.model.actuator_trntype == mj.mjtTrn.mjTRN_TENDON)
                assert set(u.model.actuator_trnid[:, 0]) == set(range(39))
                ref = reference(u, family)
                model = reduced(u)
                shapes = geometry(u.model, ref)
                assert sum(1 for x in shapes if x.get("mesh")) >= 30
                row = {
                    "key": key,
                    "family": family,
                    "variant": variant,
                    "native": native,
                    "frames": env.spec.max_episode_steps,
                    "seed": SEED,
                    "contact": "obj" in ref,
                }
                table[key] = row
                meta = dict(
                    **row,
                    source="MyoSuite 3.1.0",
                    substeps=u.frame_skip,
                    shapes=shapes,
                    ref=ref,
                )
                save("myo-" + key, model, u.data, meta)
                checks[key] = parity(env)
            finally:
                env.close()
    dump(OUT / "myo-visuals.json.gz", meshes["myo"])
    dump(OUT / "myo-catalog.json.gz", table)
    dump(CHECKS / "myo-native.json.gz", checks)
    print(
        "CPU references",
        len(table),
        "environments,",
        sum(map(len, checks.values())),
        "steps",
    )


if __name__ == "__main__":
    main()
