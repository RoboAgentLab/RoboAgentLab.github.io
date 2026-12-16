"""Generate small same-origin MJCF and robot meshes. Requires no GPU or Isaac Sim."""

import gzip
import json
from pathlib import Path
from xml.etree import ElementTree as ET

import mujoco as mj
import numpy as np
import trimesh

from rig import ASSETS, REVO, OUT, MOUNT, PIN_MOUNT, FINGERS, compile_rig, configure
import desk
import sharpa


def pack(path, obj):
    raw = json.dumps(obj, ensure_ascii=True, separators=(",", ":"), allow_nan=False)
    if "/Users/" in raw or "file=" in raw:
        raise ValueError("Expected a self-contained asset")
    path.write_bytes(gzip.compress(raw.encode(), compresslevel=8, mtime=0))
    print(path.name, path.stat().st_size)


def revo_grip(peg):
    # Open and loaded references. No grasp constraint or object tracking is used.
    # The two-point pin grip uses opposing normals on the thumb and middle finger.
    if peg:
        a = np.array([-2.454118,18.05206,60.825021,68.5171,80.72579,64.313236,
                      46.389952,9.930187,18.645715,0,1,12,10,0,1,12,10,-1,1,12,10])
        b = np.array([-2.455822,20.53138,62.434149,68.236231,80.885219,64.916832,
                      48.651119,12.43787,20.378095,0,1,12,10,0,1,12,10,-1,1,12,10])
        weights = [0,.625,1,1.2]
    else:
        a = np.array([0,4,39,25,77,51,37,1,5,0,2,35,20,0,4,39,25,0,2,35,20])
        b = np.array([0,10,50,47,77,55,45,1,7,0,6,43,43,0,10,50,47,0,6,43,43])
        weights = [0,.87,1,1.25]
    return [np.deg2rad(a+(b-a)*w) for w in weights]


def initial(robot, peg, m, free=False):
    p = m.qpos0.copy()
    if robot == "sharpa":
        point = sharpa.HAND + [0,0,.175 if free else 0.]
        p[5:12] = sharpa.ik(m, mj.MjData(m), point, sharpa.Q0)
        p[12:34] = sharpa.grasp(0,peg)
        p[34:41] = [-.1,-.24,0,.24,0,.09,0]
        p[41:63] = [.6,.05,.2,0,.17]+[.21,0,.3,.15]*3+[.03,.21,0,.3,.15]
        if free:
            p[12:34] = np.deg2rad([45,16,20,0,12]+[8,0,6,4]*3+[0,8,0,6,4])
    else:
        p[3:24] = revo_grip(peg)[0]
        if free:
            p[2] = .18
            p[3:24] = np.deg2rad([2,8,6,4,45,16,20,5,12,8,8,6,4,-3,8,6,4,-9,8,6,4])
    return p.tolist()


def export_physics(robot, peg):
    m, root, masks, surfaces = compile_rig(robot, peg, inline=True)
    kp = configure(robot,m)
    shar = robot == "sharpa"
    names = [m.body(i).name for i in range(m.nbody)]
    tips = desk.TIP if shar else ["right_" + f + "_DIP_link" for f in FINGERS]
    # Chart order: four fingers then thumb. The two rigs have different native orders.
    order = ([18,17,19,20,22,21,23,24,26,25,27,28,29,31,30,32,33,12,13,14,15,16]
             if shar else [12,13,14,15,3,4,5,6,16,17,18,19,20,21,22,23,7,8,9,10,11])
    assert sorted(order)==list(range(12 if shar else 3,34 if shar else 24))
    grasps = ([sharpa.grasp(t,peg) for t in [0,.5,.8,1]] if shar else revo_grip(peg))
    data = dict(xml=ET.tostring(root,encoding="unicode"), robot=robot, pin=peg,
                version=mj.__version__, order=order, bodies=names,
                joints=[m.joint(i).name for i in order], ranges=m.jnt_range[:m.nu].tolist(),
                kp=kp.tolist(), damping=m.dof_damping[:m.nu].tolist(),
                inertia=m.dof_armature[:m.nu].tolist(), palm=names.index(sharpa.WRIST),
                tips=[names.index(s) for s in tips], table=m.geom("table").id,
                socket=m.geom("socket_floor").id if peg else -1,
                mount=(sharpa.HAND if shar else PIN_MOUNT if peg else MOUNT).tolist(),
                grasps=[g.tolist() for g in grasps], start=initial(robot,peg,m),
                pose=initial(robot,peg,m,True), sdf=surfaces if shar else [],
                masks={k:np.flatnonzero(v).tolist() for k,v in masks.items()})
    data['cups'] = []
    for color in ('blue','white'):
        rings = json.loads((ASSETS/'cups'/(color+'.json')).read_text())['rings']
        data['cups'].append([r[0] for r in rings] + [rings[2][1], rings[0][1]])
    assert m.nu==len(kp) and m.nq==m.nu+14 and m.nv==m.nu+12
    pack(OUT / (robot+("-peg" if peg else "-cups")+".json.gz"),data)


def export_visual(robot):
    m, _, _, _ = compile_rig(robot)
    shapes = []
    for i in range(m.ngeom):
        if m.geom_group[i]!=2 or m.geom_type[i]!=mj.mjtGeom.mjGEOM_MESH:
            continue
        bid = int(m.geom_bodyid[i])
        if bid>=m.nbody-2:
            continue
        name = m.body(bid).name
        k = m.geom_dataid[i]
        start = m.mesh_vertadr[k]
        v = m.mesh_vert[start:start+m.mesh_vertnum[k]]
        start = m.mesh_faceadr[k]
        f = m.mesh_face[start:start+m.mesh_facenum[k]]
        R = np.zeros(9)
        mj.mju_quat2Mat(R,m.geom_quat[i])
        p = v @ R.reshape(3,3).T + m.geom_pos[i]
        hand = robot=="revo" or name.startswith(tuple("right_"+x+"_" for x in ["hand",*desk.FINGERS]))
        mesh = trimesh.Trimesh(vertices=p,faces=f,process=False)
        limit = 5400 if hand else 2000 if name.startswith("right") else 900
        if not hand and len(f)>12000:
            # Dense chassis and cable meshes contain overlapping components.
            # Cluster their distant detail at a sub-pixel scale in the wide view.
            grid = .0012 if name.startswith("right") else .002
            _, first, remap = np.unique(np.rint(p/grid).astype(int), axis=0,
                                        return_index=True,return_inverse=True)
            mesh=trimesh.Trimesh(vertices=p[first],faces=remap[f],process=False)
            mesh.update_faces(mesh.nondegenerate_faces() & mesh.unique_faces())
            mesh.remove_unreferenced_vertices()
        if len(mesh.faces)>limit:
            mesh=mesh.simplify_quadric_decimation(face_count=limit)
        mesh=trimesh.graph.smooth_shade(mesh,angle=np.deg2rad(48),facet_minarea=None)
        shade = np.rint(m.geom_rgba[i,:3]*255).astype(int).tolist()
        shapes.append(dict(id=bid,hand=hand,color=shade,
                     p=np.rint(mesh.vertices*100000).astype(int).ravel().tolist(),
                     t=mesh.faces.ravel().tolist()))
    pack(OUT / (robot+"-meshes.json.gz"),shapes)


def export_layout():
    layouts=json.loads((REVO/"release_layouts.json").read_text())
    routes=json.loads((REVO/"sweep_routes.json").read_text())
    out={}
    for variant,n in [("MT",519),("MX",387)]:
        out[variant]={}
        for side in ["right","left"]:
            layout=layouts[variant][side]
            assert sum(len(g["points_local_m"]) for g in layout)==n
            out[variant][side] = dict(
                regions=[dict(region=g["region"],body=g["link"].replace("plam_","palm_"),
                              start=g["start"],stop=g["stop"],ids=g["ids"],
                              points=np.array(g["points_local_m"]).round(8).tolist(),
                              normals=np.array(g["normals_local"]).round(6).tolist()) for g in layout],
                sweep=routes[variant][side])
    pack(OUT / "revo-layout.json.gz",out)


def export_probe_fixture():
    """The two probe trials use the same fixed, splayed right-hand rig."""
    with gzip.open(OUT / "revo-cups.json.gz", "rt") as source:
        cfg = json.load(source)
    with gzip.open(OUT / "revo-layout.json.gz", "rt") as layouts:
        layout = json.load(layouts)
    splay = layout["MT"]["right"]["sweep"]["splay"]
    assert layout["MX"]["right"]["sweep"]["splay"] == splay
    xml = ET.fromstring(cfg["xml"])
    model = mj.MjModel.from_xml_string(cfg["xml"])
    data = mj.MjData(model)
    data.qpos[2] = .18
    for joint, target in splay.items():
        data.joint(joint).qpos[0] = target
    mj.mj_forward(model, data)

    # Freeze the joint frames in this pose. Keep the original collision surfaces
    # and link hierarchy. The five balls are unconstrained, dynamic rigid bodies.
    world = xml.find("worldbody")
    xml.remove(xml.find("actuator"))
    for child in list(world)[1:]:
        world.remove(child)
    for node in world.iter("body"):
        i = model.body(node.get("name")).id
        parent = model.body_parentid[i]
        r = data.xmat[parent].reshape(3, 3).T
        q = np.zeros(4)
        mj.mju_mat2Quat(q, (r @ data.xmat[i].reshape(3, 3)).ravel())
        node.set("quat", desk.fmt(q))
        node.set("pos", desk.fmt(r @ (data.xpos[i] - data.xpos[parent])))
        for child in list(node):
            if child.tag in ("joint", "inertial"):
                node.remove(child)
    for finger in FINGERS:
        ball = ET.SubElement(world, "body", name="probe_" + finger)
        ET.SubElement(ball, "freejoint")
        ET.SubElement(ball, "geom", type="sphere", size=".004", mass=".02",
                      priority="2", solref=".009 1", solimp=".4 .65 .003",
                      friction=".55 .00005 .00001")
    xml.find("option").set("timestep", str(1 / 240))
    model = mj.MjModel.from_xml_string(ET.tostring(xml, encoding="unicode"))
    hand = cfg["bodies"][:-2]
    assert [model.body(i).name for i in range(len(hand))] == hand
    assert (model.nq, model.nv, model.nu) == (35, 30, 0)
    trial = mj.MjData(model)
    mj.mj_forward(model, trial)
    assert np.allclose(trial.xpos[:len(hand)], data.xpos[:len(hand)], atol=1e-8)
    assert np.allclose(trial.xmat[:len(hand)], data.xmat[:len(hand)], atol=1e-8)
    metadata = {k:cfg[k] for k in ("version", "robot", "palm", "tips")}
    pack(OUT / "revo-probes.json.gz", dict(
        metadata, xml=ET.tostring(xml, encoding="unicode"), bodies=hand,
        table=-1, probes=True, joints=[], order=[],
    ))


def export_objects():
    objects={}
    from PIL import Image
    for folder,name in [("cups","blue"),("cups","white"),("insertion","peg"),("insertion","hole_block")]:
        src=ASSETS/folder/name
        p, uv, t = [], [], []
        for line in src.with_suffix(".obj").read_text().splitlines():
            kind,*values=line.split()
            if kind=="v":
                p.extend(float(v) for v in values)
            elif kind=="vt":
                uv.extend(float(v) for v in values)
            elif kind=="f":
                t.extend(int(v.split('/')[0])-1 for v in values)
        assert len(p)//3==len(uv)//2
        objects[name]=dict(p=p,uv=uv,t=t)
        Image.open(src.with_suffix(".png")).convert("RGB").save(OUT/(name+".webp"), quality=94)
    pack(OUT / "objects.json.gz",objects)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True,parents=True)
    for robot in ["revo","sharpa"]:
        for peg in [False,True]:
            export_physics(robot,peg)
        export_visual(robot)
    export_layout()
    export_probe_fixture()
    export_objects()
