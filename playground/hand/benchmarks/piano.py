"""Bench2Dex 79. Reconstruct the keys from measured dimensions, with Revo test stands."""
import copy
from pathlib import Path
import gzip
import json
import xml.etree.ElementTree as ET

import mujoco as mj
import numpy as np
from scipy.spatial.transform import Rotation

MEDIA = Path(__file__).resolve().parents[3] / "web/blog/roboui/hand/media"
HOME = [0, 24, 34, 15] + [0, 2, 6, 3] * 3 + [12, 15, 8, 0, 0]
NOTES = [[18, 18, 23, 23, 24, 24, 23], [33, 33, 38, 38, 39, 39, 38]]
MOUNTS = [[-.25928, -.0788, .9147], [.25397, -.0788, .9147]]
ANGLE = [[0, -1, 0], [0, 0, 1], [-1, 0, 0]]


def vec(x):
    return " ".join(f"{i:.10g}" for i in x)


def extract_keys(usd):
    """USD is an input to measurement only. No meshes/textures are exported."""
    from pxr import Usd, UsdGeom
    stage = Usd.Stage.Open(str(Path(usd).resolve()))
    assert UsdGeom.GetStageUpAxis(stage) == "Z"
    bbox = UsdGeom.BBoxCache(0, ["default", "render", "proxy"])
    keys = {}
    for p in stage.Traverse():
        name = p.GetName()
        if name.startswith("link_") and name.endswith("_key") and p.IsA(UsdGeom.Xform):
            k = int(name.split("_")[1])
            b = bbox.ComputeWorldBound(p).ComputeAlignedRange()
            keys[k] = [np.round(np.array(v)*.65, 5).tolist()
                       for v in [b.GetMidpoint(), b.GetSize()]]
    assert sorted(keys) == list(range(3, 40))
    return keys


def transform(node, mirror):
    prefix = "L_" if mirror else "R_"
    for t in node.iter():
        for attr in ["name", "joint", "mesh"]:
            if t.get(attr):
                t.set(attr, prefix + t.get(attr))
        if mirror:
            # Reflection of polar vectors, axial vectors and inertia tensors.
            for attr, signs in [("vertex", [1, -1, 1]), ("pos", [1, -1, 1]),
                                ("axis", [-1, 1, -1]), ("quat", [1, -1, 1, -1]),
                                ("fullinertia", [1, 1, 1, -1, 1, -1])]:
                if t.get(attr):
                    t.set(attr, vec((np.fromstring(t.get(attr), sep=" ").reshape(-1, len(signs))*signs).ravel()))
    return node


def pair(cfg):
    xml = ET.fromstring(cfg["xml"])
    asset, bodies, motors = [xml.find(a) for a in ("asset", "worldbody", "actuator")]
    meshes, original, controls = list(asset), bodies.find("body"), list(motors)
    used = {t.get("mesh") for t in original.iter("geom")}
    for t in [asset, bodies, motors]:
        t.clear()
    for side, mount in enumerate(MOUNTS):
        mirror = side == 0
        prefix = "L_" if mirror else "R_"
        for mesh in meshes:
            if mesh.get("name") in used:
                asset.append(transform(copy.deepcopy(mesh), mirror))
        hand = transform(copy.deepcopy(original), mirror)
        rot = np.array(ANGLE)
        hand.set("pos", vec(mount))
        hand.set("quat", vec(np.roll(Rotation.from_matrix(rot).as_quat(), 1)))
        for t, axis in zip(hand.findall("joint"), rot):
            t.set("axis", vec(axis))
        for t in controls[:3]:
            motors.append(transform(copy.deepcopy(t), mirror))
        for j, (name, axis, limit) in enumerate(zip(["yaw", "pitch", "roll"], rot[::-1], [135, 55, 55])):
            name = prefix + "stage_" + name
            hand.insert(j+3, ET.Element("joint", type="hinge", name=name, axis=vec(axis),
                                       range=vec(np.deg2rad([-limit, limit]))))
            ET.SubElement(motors, "motor", joint=name, name=name + "_motor")
        bodies.append(hand)
        for t in controls[3:]:
            motors.append(transform(copy.deepcopy(t), mirror))
    return xml


def rgb(code):
    return vec([v / 255 for v in bytes.fromhex(code)] + [1])


def box(body, p, size, color, solid=True, name="", **attrs):
    kwargs = {} if solid else {"contype": "0", "conaffinity": "0"}
    return ET.SubElement(body, "geom", type="box", pos=vec(p), name=name,
                         size=vec(np.array(size) / 2), rgba=rgb(color), **kwargs, **attrs)


def prepare_hand(xml, cfg, angles=HOME):
    m = mj.MjModel.from_xml_string(ET.tostring(xml, encoding="unicode"))
    order = np.array(cfg["order"]) + 3
    kp = cfg["kp"][:3] + [850]*3 + cfg["kp"][3:]
    m.dof_damping[:54] = (cfg["damping"][:3] + [10]*3 + cfg["damping"][3:])*2
    m.dof_armature[:54] = (cfg["inertia"][:3] + [.024]*3 + cfg["inertia"][3:])*2
    d = mj.MjData(m)
    mj.mj_setConst(m, d)
    hands = []
    for side, mount in enumerate(MOUNTS):
        name = "L_" if not side else "R_"
        base = m.body(name + cfg["bodies"][1]).id
        d.qpos[order+27*side] = np.deg2rad(angles)
        hands.append(dict(side=["left", "right"][side], mount=mount, palm=base, mirror=not side,
                          tips=[base-1+i for i in cfg["tips"]], order=(order+27*side).tolist(),
                          bounds=[[-300, 300], [-230, 330], [-110, 260], [-55, 55], [-55, 55], [-135, 135]]))
    return m, d, dict(kp=kp*2, hands=hands, home=angles)


def piano(usd):
    cfg = json.load(gzip.open(MEDIA / "revo-cups.json.gz"))
    xml = pair(cfg)
    world = xml.find("worldbody")
    box(world, [0, 0, .73], [2.2, 1.1, .04], "b6a088", name="walnut")
    p = ET.SubElement(world, "body", name="obj_325_piano_1", pos="0 .24 .8172")
    box(p, [0, 0, -.038], [.84136, .37392, .058], "172332")
    for x, width in [(-.359, .123), (.404, .033)]:
        box(p, [x, -.122, .002], [width, .130, .057], "233247")
    box(p, [0, .068, .020], [.841, .236, .069], "273347")
    box(p, [.045, -.049, .050], [.681, .006, .007], "dc6840", False)
    box(p, [.042, .06, .055], [.159, .066, .005], "0a1723", False)
    for x in [-.402, .241]:
        for i in range(32):
            box(p, [x+i*.005, .063, .055], [.0026, .116, .001], "142032", False)
    for i in range(8):
        box(p, [-.186+i*.017, .058, .056], [.011, .024, .006], "abbdcc" if i else "ff935e", False)
    for i in range(4):
        ET.SubElement(p, "geom", type="cylinder", pos=vec([.15+i*.02, .06, .059]),
                      size=".008 .006", rgba=rgb("93a7b9"), contype="0", conaffinity="0")
    keys = extract_keys(usd)
    for k, (pos, size) in sorted(keys.items()):
        black = size[0] < .015
        b = ET.SubElement(p, "body", name=f"link_{k}_key", pos=vec(pos), gravcomp="1")
        ET.SubElement(b, "joint", type="slide", name=f"joint_{k}_to_1", axis="0 0 -1",
                      range="0 .01365", damping="10", stiffness="70", springref=".00015", solreflimit=".004 1")
        # White and black key bounding boxes intersect. Only collide with fingers.
        box(b, [0, 0, 0], size, "182435" if black else "f4f3ef", name=f"key{k}", mass=".025",
            contype="2", conaffinity="1", solref=".004 1", friction=".7 .005 .0001")
    # The visual case is rigid. Do not collide the keys with the underside of the case.
    for g in p.findall('geom'):
        if g.get("contype") != "0":
            g.set("contype", "4")
            g.set("conaffinity", "0")
    xml.find("default/default[@class='collision']/geom").set("conaffinity", "7")
    m, d, meta = prepare_hand(xml, cfg)
    d.qpos[54:] = .00015
    mj.mj_forward(m, d)
    meta.update(keys={k: int(m.joint(f"joint_{k}_to_1").qposadr[0]) for k in keys}, tracks=NOTES)
    return m, d, meta
