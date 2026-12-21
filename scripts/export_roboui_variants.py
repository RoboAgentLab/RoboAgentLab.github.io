"""Turn verified LIBERO-family practice fixtures into additive browser packs.

Accept an offline export directory with <work>/{snaps,pack,results,wasm,idle}
and assets/. A variant always uses LIBERO's runtime. The suite in the picker,
source, goal and fixed reset belong to the variant. No trajectories are packaged.
"""
import argparse
from collections import defaultdict, Counter
from pathlib import Path
import gzip
import hashlib
import json
import re
import struct
import xml.etree.ElementTree as ET
from roboui_fixtures import OUT, dump, pack

VARIANTS = {
    "libero-pro": ("lpro", "LIBERO-PRO"),
    "boss": ("boss", "BOSS"),
    "langgap": ("lgap", "LangGap"),
    "libero-cf": ("lcf", "LIBERO-CF"),
    "libero-10-r": ("l10r", "LIBERO-10-R"),
    "libero-occ": ("locc", "LIBERO-Occ"),
    "libero-x": ("lx", "LIBERO-X"),
    "libero-ood": ("lood", "LIBERO-OOD"),
    "libero-plus": ("lplus", "LIBERO-Plus · Layouts"),
    "libero-perm": ("perm", "LIBERO-PeRM · Task SR"),
    "libero-pro2-0": ("pro2", "LIBERO-Pro2.0 · Static"),
    "libero-vpro": ("vpro", "LIBERO-VPro · Physical"),
    "libero-roboharness": ("soma", "RoboHarness · SOMA"),
}
ORIGINAL = ("libero-pro", "boss", "langgap")

def read(path):
    return json.loads(path.read_text())

def unpack(path):
    raw = gzip.decompress(path.read_bytes())
    offset = 4 + struct.unpack_from("<I",raw)[0]
    data = {}
    for name, size in json.loads(raw[4:offset]):
        if name in data or size < 0:
            raise ValueError(path)
        data[name] = raw[offset:offset+size]
        offset += size
    if offset != len(raw):
        raise ValueError(path)
    return data

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verified(path, uid):
    row = read(path/"results"/(uid+".json"))
    if not row.get("ok") or not row.get("positive") or row.get("id") != uid:
        raise ValueError(f"Unverified native task {uid}")
    if read(path/"idle"/(uid+".json"))["flag"]:
        raise ValueError(f"Unstable reset {uid}")
    first = path/"initial"/(uid+".json")
    patched = first.is_file()
    q = read(path/("patched" if patched else "wasm")/(uid+".json"))
    diagnostic = patched or type(row.get("init")) is int or uid.startswith("perm-")
    if not (q.get("ok") and q["id"] == uid and q["steps"] == 24 and
            q["motion"] and q["clean"] and q["positive"] and q["negative"] and
            (not diagnostic or q.get("extraOK") and q.get("diagnosticSteps") == 3)):
        raise ValueError(f"Unverified browser task {uid}")
    return row, read(first) if patched else None

def group_label(uid, native):
    stem = native.rsplit("/", 1)[0]
    if uid.startswith("perm-"):
        return {"rss_version": "RSS layouts", "LIBERO_mission": "Mission"}.get(
            native.split("/")[0], native.split("/")[0].replace("_", " ").title())
    if uid.startswith("vpro-"):
        condition, suite, task = native.split("/")
        if not re.fullmatch(r"libero_(?:10|object|spatial|goal)", suite) or not re.fullmatch(r"task0[0-9]", task):
            raise ValueError(native)
        if re.fullmatch(r"D1\.(?:same_(?:affordance|category|color|position|shape)|trajectory)", condition):
            name = condition[3:].replace("_", " ").capitalize()
            return "D1 · " + ("Trajectory obstruction" if name == "Trajectory" else name)
        if re.fullmatch(r"D4\.(?:asymmetric|multipeak|taper|twist)\.(?:low|medium|high)", condition):
            _, shape, level = condition.split(".")
            return "D4 · " + shape.capitalize() + " · " + level
        raise ValueError(native)
    if uid.startswith("pro2-"):
        return native.split("/")[0].removeprefix("libero_").title()
    if uid.startswith("lpro-"):
        stem = stem.split("/", 1)[1].removeprefix("libero_")
    stem = stem.replace("/extended/", " · ").replace("libero_", "").replace("_", " ")
    return stem[0].upper() + stem[1:]

def perm_objective(x):
    """Expose the scored BDDL goal in the fixed layout, without inferring a preference."""
    cfg = x["cfg"]
    xml = ET.fromstring(x["xml"])
    p, coords = 0, {}
    for body in xml.find("worldbody").iter("body"):
        for joint in body:
            if joint.tag not in ("joint", "freejoint"):
                continue
            if joint.tag == "freejoint" or joint.get("type") == "free":
                coords[body.get("name").removesuffix("_main")] = cfg["state"]["qpos"][p:p + 3]
                p += 7
            else:
                p += 4 if joint.get("type") == "ball" else 1
    assert p == len(cfg["state"]["qpos"])

    def noun(name):
        # All fixed PeRM agent cameras look from +X. +Y is to the viewer's right.
        if re.search(r'cabinet_1_(top|middle|bottom)_region$', name):
            return name.split("_")[-2] + " drawer"
        if name.endswith("_top_side"):
            return "top shelf" if "shelf" in name else "cabinet top"
        if "desk_caddy" in name:
            return name.split("_")[3] + " compartment of the caddy"
        if name == "floor_basket_target_region":
            return "basket target area on the floor"
        key = name.removesuffix("_contain_region")
        base = re.sub(r"_\d+$", "", key)
        same = [k for k in coords if re.sub(r"_\d+$", "", k) == base]
        side = ""
        if len(same) > 1:
            values = [coords[k] for k in same]
            axis = max((0, 1), key=lambda j: max(v[j] for v in values) - min(v[j] for v in values))
            order = sorted(same, key=lambda k: coords[k][axis])
            side = ("far " if axis == 0 else "left ") if key == order[0] else (
                ("near " if axis == 0 else "right ") if key == order[-1] else "middle ")
        words = {"akita_black_bowl":"black bowl", "red_akita_black_bowl":"red bowl",
                 "red_yellow_book":"red and yellow book", "red_yellow_book_side":"red and yellow book",
                 "bigger_cheese":"large cheese box", "bbq_sauce":"BBQ sauce", "ketchup":"ketchup bottle",
                 "blue_ketchup":"blue ketchup bottle", "red_bigger_wine":"large red wine bottle",
                 "new_salad_dressing":"salad dressing", "glazed_rim_porcelain_ramekin":"ramekin",
                 "white_yellow_mug":"white and yellow mug", "porcelain_mug":"white mug"}
        return side + words.get(base, base.replace("bigger_", "large_").replace("_", " "))

    clauses = []
    for rule in sorted(cfg["rules"], key=lambda r: {"open": 0, "on": 1, "in": 1, "close": 2}[r["op"]]):
        op = rule["op"]
        obj = noun(rule["argument"])
        if op in {"open", "close"}:
            clauses.append(f"{op.title()} the {obj}.")
        else:
            dest = noun(rule["destination"])
            clauses.append(f"Put the {obj} {op} the {dest}.")
    sentence = " ".join(clauses)
    return dict(x["label"], en=sentence, zh=sentence)



def run(source, out, works=ORIGINAL):
    """Refresh the specified suites only. Preserve every unrelated published pack."""
    selected = {VARIANTS[w][0] for w in works}
    base = out/"packs"
    manifest = read(base/"index.json")
    goals = read(out/"goals.json")
    tasks = [t for t in manifest["tasks"] if t.get("variant") not in selected]
    inventory = {k:v for t in tasks for k in (t["id"],t["family"],*t.get("assets",[]))
                 for v in [manifest["files"][k]]}
    base_ids = {t["id"] for t in tasks}
    goals = {k:v for k,v in goals.items() if k in base_ids}
    # Reuse complete asset-only groups, never a different task's model or reset.
    groups = {}
    for key in sorted(inventory):
        if key == "lib" or key.startswith(("lib-set-", "lib-ext-")):
            binary = base/(key+".pack")
            if sha(binary.read_bytes()) != inventory[key]["sha256"]:
                raise ValueError(key)
            group = set(unpack(binary))
            if {"reset.json","world.xml"} & group:
                raise ValueError(key)
            groups[key] = group
    pending = defaultdict(set)
    scenes, metadata, counts = {}, {}, Counter()
    hashes = {t["definitionSha256"] for t in tasks if "definitionSha256" in t}
    for work,(variant, label) in VARIANTS.items():
        if variant not in selected:
            continue
        path = source/work
        # Extending a suite must not renumber tasks people have already tested.
        previous = {t["id"]:t["ordinal"] for t in manifest["tasks"] if t.get("variant") == variant}
        pool = sorted((path/"results").glob("*.json"),
                      key=lambda p:(previous.get(p.stem, len(previous)+1), read(p)["key"]))
        if not pool:
            raise ValueError(f"Missing {work} results.")
        for no,item in enumerate(pool,1):
            uid = item.stem
            row, cached = verified(path,uid)
            digest = row["hash"]
            if digest in hashes or uid != variant+"-"+digest[:14] or uid in base_ids:
                raise ValueError("Duplicate or invalid definition "+uid)
            hashes.add(digest)
            x = read(path/"snaps"/item.name)
            meta = x["meta"]
            if (meta["id"], meta["family"],meta["native"]) != (uid,"lib",row["key"]):
                raise ValueError(uid)
            meta.update(suite=label,variant=variant,subset=group_label(uid,meta["native"]),
                        ordinal=no,definitionSha256=digest,assets=[])
            metadata[uid] = meta
            goals[uid] = perm_objective(x) if variant == "perm" else x["label"]
            raw = unpack(path/"pack"/(uid+".pack"))
            cfg = json.loads(raw["reset.json"])
            if cfg != x["cfg"] or cfg["seed"] != meta["seed"] or not cfg["rules"]:
                raise ValueError(uid)
            if variant in ("lx", "soma", "lplus", "pro2", "vpro") or (variant in ("lcf", "locc") and row.get("init") != 0):
                # A single fixed upstream state per definition, common to every UI.
                idx = row["init"]
                # VPro puts the trial index in the native trace receipt. Other
                # variants embed it in the scene or use the default first state.
                expected = idx if variant == "vpro" else 0
                if (type(idx) is not int or not 0 <= idx < (10 if variant in ("lx", "vpro") else 50) or row["seed"] != cfg["seed"]
                        or cfg.get("resetIndex", expected) != idx or meta.get("resetIndex", expected) != idx):
                    raise ValueError("Unverified reset " + uid)
                cfg["resetIndex"] = meta["resetIndex"] = idx
                if variant in ("lplus", "pro2") and (idx != 0 or cfg["seed"] != (142 if variant == "pro2" else 0)):
                    raise ValueError("Unexpected initial state " + uid)
                if variant == "vpro":
                    distractor = meta["native"].startswith("D1.")
                    delay = 18 if distractor else 0
                    if (cfg["seed"] != 0 or cfg.get("grip0") != int(distractor)
                            or meta.get("stabilization") != delay or cfg.get("stabilization") != delay
                            or bool(cfg.get("cachedOSC")) == distractor):
                        raise ValueError("Unexpected VPro reset " + uid)
                    meta["condition"] = meta["native"].split("/")[0]
                if variant == "pro2" and (cfg.get("grip0") != 1 or meta["stabilization"] != 10
                                          or not re.fullmatch("S(0[1-9]|1[0-2])", meta["case"])):
                    raise ValueError("Expected a settled static case " + uid)
            elif variant in ("lood", "perm"):
                if (row["init"] != "reset" or cfg["seed"] != row["seed"] or cfg.get("cachedOSC")
                        or "resetIndex" in cfg or "resetIndex" in meta):
                    raise ValueError("Expected seeded reset " + uid)
            elif cfg.get("cachedOSC") and row.get("init") != 0:
                raise ValueError("Controller cache without reference state "+uid)
            if variant in ("lplus", "perm", "pro2"):
                stable_steps, gripper = (5, 0) if variant == "lplus" else (10, 1)
                if (meta.get("stabilization") != stable_steps or cfg.get("stabilization") != stable_steps
                        or cfg.get("grip0") != gripper):
                    raise ValueError("Incorrect initial conditions " + uid)
            cfg["suite"] = label
            if cached:
                if work != "langgap" or row["init"] != 0:
                    raise ValueError("Unexpected controller cache "+uid)
                cfg["cachedOSC"] = cached
            raw["reset.json"] = dump(cfg).encode()
            files = {e.attrib["file"] for e in ET.fromstring(raw["world.xml"]).iter() if "file" in e.attrib}
            if files != set(read(path/"pack"/(uid+".assets"))):
                raise ValueError(uid)
            scenes[uid] = raw
            files.difference_update(groups["lib"])
            for key, shared in sorted(groups.items()):
                if key!="lib" and shared and shared<=files:
                    meta["assets"].append(key)
                    files.difference_update(shared)
            for name in files:
                pending[name].add(uid)
            counts[variant] += 1
    for name, users in sorted(pending.items()):
        if not re.fullmatch(r"a[a-f0-9]{64}\.(?:png|stl|obj|msh)",name):
            raise ValueError("Invalid asset reference")
        binary = (source/"assets"/name).read_bytes()
        if sha(binary) != name[1:65]:
            raise ValueError("Resource changed")
        if len(users)==1:
            key = next(iter(users))
        else:
            key = "lib-ext-"+sha(dump(sorted(users)).encode())[:16]
            if key not in scenes:
                scenes[key] = {}
                for uid in users:
                    metadata[uid]["assets"].append(key)
        scenes[key][name] = binary
    for t in metadata.values():
        t["assets"].sort()
    size=0
    for name, contents in sorted(scenes.items()):
        if name in inventory or any(b"/Users/" in data or b"/home/" in data for data in contents.values()):
            raise ValueError("Invalid scene "+name)
        data = pack(contents)
        dest = base/(name+".pack")
        if not dest.exists() or dest.read_bytes()!=data:
            dest.write_bytes(data)
        inventory[name]=dict(bytes=len(data),sha256=sha(data))
        size+=len(data)
    manifest["tasks"]=tasks+list(metadata.values())
    manifest["files"]={**{k:inventory[k] for k in manifest["files"] if k in inventory and k not in scenes},
                       **{k:inventory[k] for k in sorted(scenes)}}
    # Preserve the order of existing tasks, including when refreshing a subset.
    order = {t["id"]:i for i,t in enumerate(read(base/"index.json")["tasks"])}
    if not set(order) <= {t["id"] for t in manifest["tasks"]}:
        raise ValueError("A refresh cannot silently drop existing tasks")
    manifest["tasks"].sort(key=lambda t:order.get(t["id"],len(order)))
    goals = {t["id"]:goals[t["id"]] for t in manifest["tasks"]}
    for path, data in [(out/"goals.json",goals),(base/"index.json",manifest)]:
        path.write_text(json.dumps(data, ensure_ascii=False,indent=2)+"\n")
    print(dict(counts),len(scenes),"packs",round(size/2**20,2),"MiB")

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source",type=Path)
    cli.add_argument("--out",type=Path,default=OUT)
    cli.add_argument("--works",nargs="+",choices=tuple(VARIANTS),default=ORIGINAL)
    args=cli.parse_args()
    run(args.source,args.out,args.works)
