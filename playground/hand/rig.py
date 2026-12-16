"""Build the browser task models from pinned upstream releases."""

import os
from pathlib import Path
from xml.etree import ElementTree as ET

import mujoco as mj
import numpy as np

import desk
import sharpa

ASSETS = Path(os.environ["ASSETS"]).resolve()
BRAIN = Path(os.environ["BRAIN"]).resolve() / "revo3_system"
REVO = Path(os.environ["REVO"]).resolve() / "src/revosim/assets"
OUT = Path(os.environ["OUT"]).resolve()
REVO_XML = BRAIN / "optimized/right_20261027/revo3_right.xml"
W01_XML = next(ASSETS.glob("models/d01/ha2.0/d01-s-w01/mjcf/*-precise-collision.xml"))
FINGERS = ["thumb", "index", "middle", "ring", "little"]
MOUNT = np.array([.332, -.232, .791])
PIN_MOUNT = np.array([.352435517351, -.218987972028, .800280950730])


def build_xml(robot, peg=False):
    path = REVO_XML if robot == "revo" else W01_XML
    root = ET.parse(path).getroot()
    for node in root.find("asset"):
        if "file" in node.attrib:
            node.set("file", str((path.parent / node.get("file")).resolve()))
    world = root.find("worldbody")
    if robot == "revo":
        # A 3-axis test stand, in metres. The wrist rotation is constant.
        body = world.find("body")
        body.set("pos", desk.fmt(PIN_MOUNT if peg else MOUNT))
        body.set("quat", ".5 .5 .5 .5")
        for i in range(3):
            body.insert(i, ET.Element(
                "joint", type="slide", name="stage_" + "xyz"[i],
                axis=desk.fmt(sharpa.ROT[i]), range="-.35 .35"
            ))
        actuator = ET.SubElement(root, "actuator")
        for j in body.iter("joint"):
            ET.SubElement(actuator, "motor", name=j.get("name") + "_motor", joint=j.get("name"))
        for g in world.iter("geom"):
            if g.get("class") == "collision":
                g.set("solref", ".004 1")
                g.set("friction", "1.15 .001 .0001")
    else:
        ET.SubElement(root.find("contact"), "exclude",
                      body1="lower_body_base_link", body2="lower_body_link_1")
    option = root.find("option")
    option.attrib.update(timestep=".001", iterations="60", noslip_iterations="0",
                         impratio="60", integrator="implicitfast")
    flag = option.find("flag")
    if flag is not None:
        flag.set("nativeccd", "enable")
    ET.SubElement(world, "geom", type="box", name="table",
                  pos=desk.fmt([.57, -.04, desk.TABLE - .024]), size=".31 .43 .024",
                  friction="1 .001 .0001", contype="1", conaffinity="262143", solref=".004 1")
    surfaces = (desk.insertion(root, ASSETS / "insertion") if peg else
                desk.cups(root, ASSETS / "cups"))
    return root, surfaces


def physical(root):
    """Inline collision vertices. Each source convex part remains a separate geom."""
    import trimesh
    world = root.find("worldbody")
    for b in list(world.iter("body")) + [world]:
        for geom in b.findall("geom"):
            if geom.get("class") == "visual" or geom.get("contype") == geom.get("conaffinity") == "0":
                b.remove(geom)
                continue
            geom.attrib.pop("material", None)
    used = {g.get("mesh") for g in world.iter("geom")}
    assets = root.find("asset")
    for mesh in list(assets):
        if mesh.tag != "mesh" or mesh.get("name") not in used:
            assets.remove(mesh)
        elif "file" in mesh.attrib:
            source = mesh.attrib.pop("file")
            points = trimesh.load(source, process=False).vertices
            mesh.set("vertex", desk.fmt(np.unique(points.astype(np.float32), axis=0)))
    for comment_owner in root.iter():
        if comment_owner.text and not comment_owner.text.strip():
            comment_owner.text = None
        comment_owner.tail = None


def compile_rig(robot, peg=False, inline=False):
    root, surfaces = build_xml(robot, peg)
    if inline:
        physical(root)
    spec = mj.MjSpec.from_string(ET.tostring(root, encoding="unicode"))
    masks = {}
    if robot == "sharpa":
        for name in surfaces:
            spec.mesh(name).needsdf = True
        masks = desk.taxels(spec, ASSETS / "sensor" / "W01")
    model = spec.compile()
    if inline and masks:
        # Keep full precision of the collision/housing coordinates and inertias.
        # Only these sensor elements are added through mjSpec.
        tree = ET.fromstring(spec.to_xml())
        for mesh in tree.findall("asset/mesh"):
            if mesh.get("name", "").startswith("surface_"):
                root.find("asset").append(mesh)
        for tip in desk.TIP:
            root.find(f".//body[@name='{tip}']").append(
                tree.find(f".//geom[@name='{tip}_sensor']"))
        root.append(tree.find("sensor"))
    return model, root, masks, surfaces


def configure(robot, m):
    if robot == "sharpa":
        return sharpa.configure(m)
    # Torque PD gains of our simulated XYZ stand and 21 revolute joints.
    kp = np.full(24, 4.0)
    kp[:3] = 12000.
    for i in range(3,24):
        name = m.joint(i).name
        if "PIP" in name:
            kp[i] = 2.
        if "DIP" in name:
            kp[i] = 1.2
        if "thumb" in name:
            kp[i] *= 1.55
    m.dof_armature[:24] = np.r_[.35, .35, .35, [.0006]*21]
    m.dof_damping[:24] = np.r_[240., 240., 240., .055 * np.sqrt(kp[3:])]
    return kp
