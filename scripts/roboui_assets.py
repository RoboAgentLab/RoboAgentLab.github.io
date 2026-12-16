"""Package content-addressed models shared by browser manipulation scenes."""

import hashlib
import io
import json
import xml.etree.ElementTree as ET
from collections import defaultdict
from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image
from roboui_fixtures import dump, pack, write_packages


@cache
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


@cache
def asset_id(path):
    return "a" + hashlib.sha256(resource(path)).hexdigest() + Path(path).suffix


def assemble(snapshots, out, family, task_ids):
    """Deduplicate by content, then bundle assets needed by the same set of tasks."""
    users, files, info, raw, goals = defaultdict(set), {}, {}, {}, {}
    for key in task_ids:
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
    assert info and len(info) == len(task_ids)
    raw[family] = {}
    for name, keys in sorted(users.items()):
        if len(keys) == 1:
            raw[next(iter(keys))][name] = files[name]
        elif len(keys) == len(info):
            raw[family][name] = files[name]
        else:
            bundle = family + "-set-" + hashlib.sha256(dump(sorted(keys)).encode()).hexdigest()[:16]
            if bundle not in raw:
                raw[bundle] = {}
                for key in keys:
                    info[key]["assets"].append(bundle)
            raw[bundle][name] = files[name]
    packs = {k: pack(f) for k, f in raw.items()}
    for meta in info.values():
        meta["assets"].sort()
    sizes = [sum(len(packs[k]) for k in (family, t["id"], *t["assets"])) / 2**20 for t in info.values()]
    print(
        "Assets, sets, MiB (min/median/max):",
        len(files),
        len(raw) - len(info),
        *(round(x, 2) for x in [min(sizes), np.median(sizes), max(sizes)]),
    )
    write_packages(out / "packs", {family}, list(info.values()), packs)
    f = out / "goals.json"
    old = json.loads(f.read_text()) if f.exists() else {}
    f.write_text(json.dumps({**old, **goals}, ensure_ascii=False, indent=2) + "\n")
