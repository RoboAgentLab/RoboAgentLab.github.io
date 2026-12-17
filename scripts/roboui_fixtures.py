"""Lossless, reproducible robot and task bundles for the offline exporter scripts."""
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import struct
import xml.etree.ElementTree as ET

import numpy as np

OUT = Path(__file__).resolve().parents[1] / "playground/mujoco"


def dump(obj):
    def plain(x):
        if isinstance(x, (np.ndarray, np.generic)):
            return x.tolist()
        raise TypeError(type(x))
    return json.dumps(obj, default=plain, separators=(",", ":"), allow_nan=False, ensure_ascii=False)


def pack(files):
    entries = sorted(files.items())
    header = dump([(k, len(v)) for k, v in entries]).encode()
    body = struct.pack("<I", len(header)) + header + b"".join(v for _, v in entries)
    return gzip.compress(body, compresslevel=9, mtime=0)


def save(out, inventory, records):
    out.mkdir(exist_ok=True, parents=True)
    # Share all common resources once per robot. All other assets are fetched
    # with their individual task, with larger shared textures stored only once.
    packages = {}
    for family, tasks in inventory.items():
        use = Counter(k for files in tasks.values() for k in files if k != "reset.json")
        shared = {}
        for key, files in tasks.items():
            for name in list(files):
                if use[name] > 1:
                    value = files.pop(name)
                    if shared.setdefault(name, value) != value:
                        raise ValueError("Shared asset has different content: " + name)
            packages[key] = pack(files)
        packages[family] = pack(shared)
    write_packages(out, inventory, records, packages)


def write_packages(out, inventory, records, packages):
    out.mkdir(exist_ok=True, parents=True)
    manifest = {k: dict(bytes=len(v), sha256=hashlib.sha256(v).hexdigest()) for k, v in packages.items()}
    for key, blob in packages.items():
        (out / (key + ".pack")).write_bytes(blob)
    index = out / "index.json"
    # Each upstream package may require its own Python and MuJoCo versions.
    # Keep other suites intact when refreshing one isolated environment.
    entries = {}
    existing = {}
    old = {"tasks": [], "files": {}}
    if index.is_file():
        old = json.loads(index.read_text())
        for item in old["tasks"]:
            group = item["family"]
            if group in inventory:
                entries.setdefault(group, [])
            else:
                entries.setdefault(group, []).append(item)
                for k in (item["id"], group, *item.get("assets", [])):
                    existing[k] = old["files"][k]
    for record in records:
        entries.setdefault(record["family"], []).append(record)
    all_records = [t for group in entries.values() for t in group]
    info = {**existing, **manifest}
    files = {}
    for group, items in entries.items():
        for task in items:
            for key in (task["id"], *task.get("assets", [])):
                files[key] = info[key]
        if items:
            files[group] = info[group]
    # Adding a family must leave the other suites in the same order, even
    # when later packs for the same controller were published separately.
    order = {t["id"]: n for n,t in enumerate(old["tasks"])}
    all_records.sort(key=lambda t: order.get(t["id"], len(order)))
    files = {**{k: files[k] for k in old["files"] if k in files}, **files}
    index.write_text(json.dumps(dict(tasks=all_records, files=files), ensure_ascii=False, indent=2) + "\n")
    print(f"{len(records)} native resets, {sum(map(len, packages.values())) / 2**20:.2f} MiB")


def model_files(root, xml):
    """Read model dependencies under the original filenames without altering XML."""
    root = Path(root).resolve()
    files = {}

    def add(path):
        path = path.resolve()
        key = path.relative_to(root).as_posix()
        if key in files:
            return
        files[key] = path.read_bytes()
        if path.suffix != ".xml":
            return
        for tag in ET.fromstring(files[key]).iter():
            if tag.tag not in ("include", "mesh", "texture", "hfield", "skin") or "file" not in tag.attrib:
                continue
            name = tag.attrib["file"]
            child = root / name
            add(child if child.is_file() else path.parent / name)

    add(root / xml)
    return files


def base_state(m, d):
    state = {name: getattr(d, name).ravel().copy() for name in (
        "qpos", "qvel", "act", "ctrl", "mocap_pos", "mocap_quat", "qacc_warmstart", "eq_active", "qfrc_applied")}
    return dict(time=d.time, changes={}, state=state,
                shape=[m.nbody, m.ngeom, m.njnt, m.nsite, m.nq, m.nv, m.nu, m.nmocap])
