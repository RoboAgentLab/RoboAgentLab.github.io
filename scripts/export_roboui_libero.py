"""Build frozen LIBERO practice scenes and optional native policy-step traces.

Run with the upstream LIBERO checkout at 8f1084e3132a39270c3a13ebe37270a43ece2a01,
robosuite 1.4.0 and mujoco 3.2.3. LIBERO_CONFIG_PATH must point to its configuration.
"""
import argparse
from collections import defaultdict
from functools import lru_cache
import hashlib
import io
import json
from pathlib import Path
import random
import re
import xml.etree.ElementTree as ET

from PIL import Image
import mujoco
import numpy as np
import robosuite
from libero.libero import get_libero_path
from libero.libero.benchmark import task_maps
from libero.libero.envs.env_wrapper import ControlEnv
from roboui_fixtures import OUT, base_state, dump, pack, write_packages

SEED = 42
GROUPS = ["spatial", "object", "goal", "10", "90"]


def cases():
    for group in GROUPS:
        for i, task in enumerate(task_maps["libero_" + group].values(), 1):
            yield group, i, task


def sample(t, seed):
    f = Path(get_libero_path("bddl_files"), t.problem_folder, t.bddl_file)
    random.seed(seed)
    np.random.seed(seed)
    w = ControlEnv(bddl_file_name=str(f), has_renderer=False, has_offscreen_renderer=False, use_camera_obs=False)
    w.seed(seed)
    w.reset()
    return w


def predicate(e, m, term):
    op, key = term[0], term[-1]
    state = e.object_states_dict[key]
    obj = e.get_object(key)
    site = state.object_state_type == "site"
    parent = state.parent_name if site else key
    rule = dict(op=op, argument=term[1], destination=key)
    if op in ("open", "close", "turnon", "turnoff"):
        joints = [int(m.joint(k).qposadr[0]) for k in obj.joints]
        assert joints and all(m.joint(k).type[0] in (2, 3) for k in obj.joints)
        p = e.get_object(parent)
        articulation = p.object_properties["articulation"]
        ranges = articulation["default_" + op + "_ranges"]
        # Match the native comparisons, including strict zero crossings.
        tests = {"open": ("lt", max(ranges)), "close": ("gt", min(ranges)),
                 "turnon": ("ge", min(ranges)), "turnoff": ("lt", max(ranges))}
        comparison, threshold = tests[op]
        check = getattr(p, dict(open="is_open", close="is_close", turnon="turn_on", turnoff="turn_off")[op])
        for x in [threshold, threshold - .001, threshold + .001]:
            assert bool(check(x)) == dict(lt=x < threshold, gt=x > threshold, ge=x >= threshold)[comparison]
        rule.update(joints=joints, comparison=comparison, threshold=threshold, parent=parent)
        return rule
    assert op in ("on", "in")
    rule["body"] = e.obj_body_id[term[1]]
    if site:
        rule.update(site=m.site(key).id, size=obj.size)
    else:
        assert op == "on"
        rule["targetBody"] = e.obj_body_id[key]
    if parent is not None and op == "on":
        def colliders(k):
            return [m.geom(n).id for n in e.get_object(k).contact_geoms]
        rule.update(a=colliders(term[1]), b=colliders(parent))
        assert rule["a"] and rule["b"]
    return rule


def snapshot(w, group, number, task, seed):
    e = w.env
    r = e.robots[0]
    c = r.controller
    m, d = e.sim.model._model, e.sim.data._data
    config = base_state(m, d)
    xml = e.model.get_xml()
    raw = mujoco.MjModel.from_xml_string(xml)
    for name in ("body_pos", "body_quat", "site_rgba", "geom_rgba", "geom_pos", "geom_quat", "mat_rgba", "dof_damping"):
        a, b = [getattr(s, name).ravel() for s in (raw, m)]
        if not np.array_equal(a, b):
            config["changes"][name] = [[i, b[i]] for i in np.flatnonzero(a != b)]
    assert c.name == "OSC_POSE" and c.uncoupling and c.interpolator_ori is None
    assert np.allclose(c.output_max, [.05] * 3 + [.5] * 3)
    assert m.nu == 9 and list(r._ref_joint_actuator_indexes) == list(range(7))
    assert list(r._ref_joint_pos_indexes) == list(r._ref_joint_vel_indexes) == list(range(7))
    assert list(r._ref_joint_gripper_actuator_indexes) == [7, 8]
    rules = [predicate(e, m, term) for term in e.parsed_problem["goal_state"]]
    assert not e._check_success()
    bodies = {k: v for k, v in e.obj_body_id.items() if k in e.objects_dict or k in e.fixtures_dict}
    key = f"lib-{group}-{number:02d}"
    native = "libero_" + group + "/" + task.name
    # Use the actual language instruction, including object qualifiers.
    instruction = " ".join(e.parsed_problem["language_instruction"]).strip()
    instruction = instruction[:1].upper() + instruction[1:] + "."
    task_info = dict(id=key, family="lib", suite="LIBERO", native=native, robot="Franka Panda",
                     source="Lifelong-Robot-Learning/LIBERO", sourceVersion="8f1084e · robosuite 1.4.0",
                     hasGrip=True, rotation=True, seed=seed, successMode="terminal")
    config.update(task_info, rules=rules, xml="world.xml", target=None, dt=m.opt.timestep,
                  arm0=c.initial_joint, rotation0=c.goal_ori.ravel(), kp=c.kp, kd=c.kd, scale=c.output_max,
                  fingers=["gripper0_leftfinger", "gripper0_rightfinger"], hand="gripper0_eef", tcp=c.eef_name,
                  joints=[m.joint(i).name for i in range(7)], steps=int(e.control_timestep / e.model_timestep),
                  speed=r.gripper.speed, bodies=bodies, table=e.workspace_offset[2],
                  camera=m.camera("agentview").id)
    assert all(m.body(name).id >= 0 for name in config["fingers"]+[config["hand"]])
    assert config["steps"] == 25
    for key in bodies:
        if key.startswith("flat_stove_") and m.site(key + "_burner").id >= 0:
            config["burner"] = [m.site(key + "_burner").id, m.joint(e.get_object(key).joints[0]).qposadr[0]]
    return xml, config, task_info, dict(object=rules[0]["argument"], en=instruction, zh=instruction)


def trace(w, cfg, path):
    e = w.env
    m, d = e.sim.model._model, e.sim.data._data
    c = e.robots[0].controller
    def record():
        return dict(q=d.qpos.copy(), v=d.qvel.copy(), xyz=d.site(c.eef_name).xpos.copy(),
                    u=d.ctrl.copy(), hit=bool(e._check_success()),
                    rules=[bool(e._eval_predicate(g)) for g in e.parsed_problem["goal_state"]])
    refs = [record()]
    for action, times in [
            ([0,0,0,0,0,0,-1], 6), ([.42,.17,-.4,0,0,0,-1], 7),
            ([0,0,0,0,0,.11,1], 5), ([.08,-.24,.36,.07,-.02,0,-1], 6)]:
        for _ in range(times):
            _, _, done, _ = w.step(np.asarray(action))
            row = record()
            assert row["hit"] == done
            refs.append(dict(action=action, **row))
            if done:
                break
    (path / (cfg["id"] + ".json")).write_text(dump(refs))


def export(out, traces, pattern="."):
    assert mujoco.__version__ == "3.2.3"
    out.mkdir(parents=True, exist_ok=True)
    for group, number, task in cases():
        key = f"lib-{group}-{number:02d}"
        if not re.search(pattern, key):
            continue
        w = sample(task, SEED)
        try:
            xml, cfg, meta, label = snapshot(w, group, number, task, SEED)
            if traces:
                traces.mkdir(parents=True, exist_ok=True)
                trace(w, cfg, traces)
            (out / (key+".json")).write_text(dump(dict(xml=xml, cfg=cfg, meta=meta, label=label)))
            print(key, len(cfg["rules"]), cfg["table"], flush=True)
        finally:
            w.close()


@lru_cache(maxsize=None)
def resource(path):
    f = Path(path)
    if not f.is_file() or f.suffix not in (".png", ".obj", ".msh", ".stl"):
        raise ValueError("Unknown simulation resource: " + path)
    if f.suffix == ".png":
        # Display-only texture level. Keep the mesh triangles and collision assets exact.
        with Image.open(f) as im:
            if max(im.size) > 512:
                im.thumbnail((512, 512), Image.Resampling.LANCZOS)
                buff = io.BytesIO()
                im.save(buff, "PNG")
                return buff.getvalue()
    return f.read_bytes()


@lru_cache(maxsize=None)
def asset_id(path):
    return "a" + hashlib.sha256(resource(path)).hexdigest() + Path(path).suffix


def assemble(snapshots, out):
    """Deduplicate by content, then bundle assets needed by the same set of tasks."""
    users, files, info, raw, goals = defaultdict(set), {}, {}, {}, {}
    for group, number, t in cases():
        key = f"lib-{group}-{number:02d}"
        x = json.loads((snapshots / (key + ".json")).read_text())
        meta = x["meta"]
        assert key == meta["id"]
        info[key] = dict(meta, assets=[])
        xml = ET.fromstring(x["xml"])
        xml.find("compiler").attrib.pop("meshdir", None)
        # robosuite's legacy 5000 x 5000 reservation consumes ~1.3 GiB per
        # instance in WASM. Use the dynamic arena; fail loudly on a warning.
        arena = xml.find("size")
        for legacy in ("nconmax", "njmax", "nstack"):
            arena.attrib.pop(legacy, None)
        arena.set("memory", "64M")
        for el in xml.iter():
            if "file" not in el.attrib:
                continue
            assert el.tag in ("texture", "mesh") and el.get("name")
            path = el.attrib["file"]
            path_key = asset_id(path)
            el.set("file", path_key)
            files[path_key] = resource(path)
            users[path_key].add(key)
        raw[key] = {"world.xml": ET.tostring(xml), "reset.json": dump(x["cfg"]).encode()}
        if any(b"/Users/" in data or b"/home/" in data for data in raw[key].values()):
            raise ValueError("Local path in scene archive")
        goals[key] = x["label"]
    assert len(info) == 130
    raw["lib"] = {}
    for name, keys in sorted(users.items()):
        if len(keys) == 1:
            raw[next(iter(keys))][name] = files[name]
        elif len(keys) == len(info):
            raw["lib"][name] = files[name]
        else:
            bundle = "lib-set-" + hashlib.sha256(dump(sorted(keys)).encode()).hexdigest()[:16]
            if bundle not in raw:
                raw[bundle] = {}
                for key in keys:
                    info[key]["assets"].append(bundle)
            raw[bundle][name] = files[name]
    packs = {k: pack(f) for k, f in raw.items()}
    for meta in info.values():
        meta["assets"].sort()
    sizes = [sum(len(packs[k]) for k in ("lib", t["id"], *t["assets"])) / 2**20 for t in info.values()]
    print("Assets, sets, MiB (min/median/max):", len(files), len(raw)-len(info),
          *(round(x, 2) for x in [min(sizes), np.median(sizes), max(sizes)]))
    write_packages(out / "packs", {"lib"}, list(info.values()), packs)
    f = out / "goals.json"
    old = json.loads(f.read_text()) if f.exists() else {}
    f.write_text(json.dumps({**old, **goals}, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshots", required=True, type=Path)
    parser.add_argument("--traces", type=Path)
    parser.add_argument("--package-only", action="store_true")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    if not args.package_only:
        export(args.snapshots, args.traces)
    assemble(args.snapshots, args.out)
