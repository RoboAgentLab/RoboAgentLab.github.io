"""Compile the native DexJoCo 1.1 simulation from an upstream initial state.

The published scene has zero policy actions. A demonstration, when present
locally, is read only by the offline validation scripts.
"""
import argparse
import gc
import hashlib
import re
from pathlib import Path

import mujoco as mj
import numpy as np
from PIL import Image

from dexdata import TASKS, create, example
from export import OUT, compact_model, dump, meshes, save, visuals

# Object/task ids used by the task state machines. Discarding visual meshes
# reindexes geoms, but leaves bodies, sites, joints and sensors unchanged.
FIELDS = {
    "click_mouse": "mouse_joint_initial mousepad_radius",
    "water_plant": "plant_body_id ref_site_id",
    "fold_glasses": "box_body_id",
    "pick_bucket": "initial_bottom_heights bucket_site_ids",
    "pinch_tongs": "lift_z",
    "hammer_nail": "face_geom_id hammer_geom_ids nail_geom_ids nail_initial_position nail_mocap_id previous_face_z orig_nail_quat",
    "bimanual_assembly": "bottom_geom_id peg_geom_id",
    "bimanual_hanoi": "base_body_id base_upper_top_z disk_body_ids disk_dof_ids disk_half_heights post_site_ids",
    "bimanual_unlock_ipad": "button_ids fingertip_ids",
    "bimanual_microwave_cook": "door_qpos_id interior_min interior_max microwave_body_id start_button_id",
    "bimanual_photograph": "shutter_geom_id camera_geom_ids view_site_id",
}
GEOMS = {"button_ids", "fingertip_ids", "start_button_id"}


def robot(g, slot, dual):
    m, d = g.model, g.data
    side = ("right", "left")[slot]
    suffix = "_" + side if dual else ""
    arm = np.atleast_2d(g.arm_dof_ids)[slot]
    acts = np.atleast_2d(g.arm_actuator_ids)[slot]
    assert np.all(np.diff(arm) == 1) and np.all(np.diff(acts) == 1)
    assert np.all(m.jnt_qposadr[m.actuator_trnid[acts, 0]] == arm)
    idx = g.mocap_ids[slot] if dual else getattr(g, "robot_mocap_id", 0)
    site = g.site_ids[slot] if dual else g.site_id
    native = np.asarray(g.finger_actuator_ids).reshape(-1, 16)[slot]
    order = [m.actuator(f"{s}a{i}"+suffix).id for s in ("ff","mf","rf","th") for i in range(4)]
    assert sorted(order) == sorted(native)
    fingers = ("th", "ff", "mf", "rf")
    tips = [m.body(s+"_tip"+suffix).id for s in fingers]
    bones = [[i for i in range(m.nbody)
              if m.body(i).name.startswith(s+"_") and m.body(i).name.endswith(suffix)] for s in fingers]
    bounds = np.stack((g.action_space.low[slot*23:slot*23+3],
                       g.action_space.high[slot*23:slot*23+3]), axis=1)
    mm = (bounds - d.mocap_pos[idx, :, None])*1000
    travel = [[max(-950, int(np.ceil(a))), min(950, int(np.floor(b)))] for a,b in mm]
    return dict(slot=slot, side=side, mount=d.mocap_pos[idx], quat=d.mocap_quat[idx], site=site, mocap=idx,
                offset=arm[0], actuator=acts[0], native=native, tips=tips, bones=bones, order=order,
                joints=m.jnt_qposadr[m.actuator_trnid[order, 0]], fingers=[1,2,3,0], groups=[4]*4,
                bounds=travel+[[-180,180]]*3)


def surface(m, i, obj):
    # Carry over the task objects' UV seams. The table is rendered separately.
    j, a = m.geom_matid[i], m.geom_dataid[i]
    if j < 0:
        return False
    mat = m.mat(j).name
    tex = m.mat_texid[j,1]
    use_map = tex >= 0 and a >= 0 and m.mesh_texcoordnum[a] > 0
    if use_map or mat == "casia_logo_mat":
        if mat.startswith("wall") or "table" in mat:
            return False
        h,w,channels = m.tex_height[tex],m.tex_width[tex],m.tex_nchannel[tex]
        at = m.tex_adr[tex]
        pixels = m.tex_data[at:at+h*w*channels].tobytes()
        name = "surface-"+hashlib.sha256(pixels).hexdigest()[:16]+".jpg"
        if not (OUT/name).is_file():
            image = Image.frombytes("RGB",(w,h),pixels)
            image.thumbnail((1024,1024))
            image.save(OUT/name,quality=88,optimize=True)
        obj["texture"] = name
    precise = mat in ("Material_grey","original-3_material_0_0","original-4_material_0_0")
    if not use_map and not (precise and a >= 0):
        return False
    start = m.mesh_faceadr[a]
    n = m.mesh_facenum[a]
    faces = m.mesh_face[start:start+n]
    vertices = m.mesh_vert[m.mesh_vertadr[a]+faces.ravel()]
    data = np.rint(vertices*1e5).astype(np.int32)
    if use_map:
        coords = m.mesh_facetexcoord[start:start+n].ravel()
        assert (coords>=0).all()
        uv = m.mesh_texcoord[m.mesh_texcoordadr[a]+coords]
        data = np.column_stack((data, np.rint(uv*1e5).astype(np.int32)))
    packed, remap = np.unique(data,axis=0,return_inverse=True)
    key = hashlib.sha256(data.tobytes()).hexdigest()[:16]
    obj["mesh"] = key
    mesh = dict(p=packed[:,:3].ravel(), t=remap.ravel())
    if use_map:
        mesh["uv"] = (packed[:,3:].ravel()/1e5).round(5)
    meshes["dexjoco"][key] = mesh
    return True


def compile_task(root, name, episode):
    module,g = create(name)
    g.reset(seed=0, options={"initial_state":example(root,name,episode,actions=False)})
    m,d = g.model,g.data
    model = compact_model(m,module.XML_PATH.resolve())
    keep = [i for i in range(m.ngeom) if m.geom_contype[i] or m.geom_conaffinity[i]
            or m.geom(i).name in ("mouse","display_geom","tongs")]
    for field in ("geom_bodyid","geom_type","geom_group"):
        np.testing.assert_array_equal(getattr(m,field)[keep],getattr(model,field))
    for field in ("geom_pos","geom_size","geom_quat","geom_friction","geom_solref","geom_solimp"):
        getattr(model,field)[:] = getattr(m,field)[keep]
    ref = {}
    for key in FIELDS[name].split():
        value = getattr(g,key)
        if key in GEOMS or re.search("_geom_ids?$",key):
            if key.endswith("ids"):
                value = [keep.index(i) for i in (sorted(value) if isinstance(value,set) else value) if i in keep]
            else:
                value = keep.index(value)
        ref[key] = value
    if name in ("click_mouse","bimanual_photograph"):
        for key in (["mousepad"] if name == "click_mouse" else ["axis","region"]):
            i = getattr(g, key+"_geom_id")
            R = np.empty(9)
            mj.mju_quat2Mat(R, m.geom_quat[i])
            ref[key] = dict(body=m.geom_bodyid[i], pos=m.geom_pos[i], rotation=R)
    if name == "bimanual_photograph":
        cam = m.camera("cam_pos_z")
        assert cam.bodyid[0] == m.geom("camera_live_screen").bodyid[0]
        ref["lens"] = dict(body=cam.bodyid[0], pos=cam.pos, quat=cam.quat, fovy=float(cam.fovy[0]))
        ref["region"]["quat"] = m.geom_quat[g.region_geom_id]
        ref["region"]["size"] = m.geom_size[g.region_geom_id, :2]
        assert np.allclose(ref["region"]["size"], [module.TARGET_RADIUS, module.TARGET_HALF_HEIGHT])
    if name == "fold_glasses":
        ref["box"] = m.body_pos[g.box_body_id]
    if name == "water_plant":
        m.geom_rgba[g.cone_geom_id,3] = .45
        ref["cone"] = m.geom(g.cone_geom_id).name
    if name == "bimanual_unlock_ipad":
        ref["screen"] = m.geom(g.screen_id).name
        ref["password"] = list(g.state_machine.password)
    sensors = {m.sensor(i).name:m.sensor_adr[i] for i in range(m.nsensor)
               if not m.sensor(i).name.startswith(("franka/","panda/"))}
    dual = g.action_dim == 46
    hands = [robot(g,j,dual) for j in ([1,0] if dual else [0])]
    meta = dict(suite="dexjoco",family="dexjoco",native=name,seed=0,episode=episode,hands=hands,
                budget=module.MAX_EPISODE_STEPS,frames=int(module.CONTROL_TIMESTEP//module.PHYSICS_TIMESTEP),
                ref=ref, signals=sensors, sensors=[], geomBody=model.geom_bodyid,
                geoms=visuals(m,"dexjoco",surface), camera=[[-.24,0,1.22],1.0,1.53 if dual else 1.05,1.5,.63])
    assert meta["frames"] == 10
    save("dexjoco-"+name,model,d,meta)
    g.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root",type=Path)
    parser.add_argument("--tasks",nargs="+",choices=TASKS,default=TASKS)
    args = parser.parse_args()
    assert mj.__version__ == "3.4.0"
    OUT.mkdir(exist_ok=True, parents=True)
    for task in args.tasks:
        compile_task(args.root,task,0)
        gc.collect()
    if args.tasks == TASKS:
        dump(OUT/"dexjoco-visuals.json.gz", meshes["dexjoco"])
