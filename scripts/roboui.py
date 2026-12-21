"""Assemble self-contained, isolated simulator and panel frames for Pages."""
import base64
import csv
import gzip
import hashlib
from html import escape
import json
from pathlib import Path
from urllib.parse import urlencode
import re
import shutil
import struct

POLICY = (
    "default-src 'none'; base-uri 'none'; form-action 'none'; "
    "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; "
    "img-src data: blob:; media-src blob: data:; font-src data:; connect-src 'none'"
)
TAG = '<meta http-equiv="Content-Security-Policy" content="' + POLICY + '">'
NOTICE = "<!-- Adapted for the RoboAgentLab browser playground. See blog/roboui/credits.txt. -->"
INCLUDE = re.compile(r"<!-- inline ((?:adapters|vendor)/[\w./-]+) -->")


def swap(text, before, after):
    if text.count(before) != 1:
        raise ValueError(f"Expected exactly one occurrence of {before!r}")
    return text.replace(before, after)


FAMILIES = {
    "native": ("Native controls", "原生操控"),
    "step": ("Motion & queues", "点动与队列"),
    "target": ("3D targets", "三维目标"),
    "pixel": ("Image targets", "图像选点"),
    "skill": ("Skills", "技能"),
    "position": ("Position targets", "位置目标"),
}
PLAY_URL = "https://roboagentlab.github.io/blog/roboui/play/"


HAND_URL = "https://roboagentlab.github.io/blog/roboui/hand/"
HANDS = {"revo": "Revo 3 MT", "mx": "Revo 3 MX", "sharpa": "Sharpa W01"}
EXERCISES = ("pose", "lift", "gentle", "nest", "insert")
FEEDBACK = ("touch", "vision")
WRIST = ("jog", "keys", "drag", "gizmo", "point", "path", "pose", "sliders")


def build_hands(source, target):
    """Keep the hand exercises separate from the Panda test matrix."""
    media = target / "media"
    shutil.copyfile(source / "vendor/skydive/three.min.js", media / "three.min.js")
    pins = json.loads((source / "hand/hashes.json").read_text())
    for name, expected in pins.items():
        if hashlib.sha256((media / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Unexpected hand simulation asset {name}")
    with (target / "cases.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(("case_id", "robot_id", "robot", "task_id", "feedback", "url", "url_zh"))
        for robot, label in HANDS.items():
            for task in EXERCISES:
                for mode in FEEDBACK:
                    link = HAND_URL + "?" + urlencode({"robot": robot, "task": task, "mode": mode})
                    writer.writerow((f"{robot}__{task}__{mode}", robot, label, task, mode,
                                     link + "&lang=en", link + "&lang=zh"))

    with (target / "wrist.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(("case_id", "wrist", "url", "url_zh"))
        for robot in HANDS:
            for task in EXERCISES:
                if task == "pose":
                    continue
                for mode in FEEDBACK:
                    for wrist in WRIST:
                        query = {"robot": robot, "task": task, "mode": mode, "wrist": wrist}
                        link = HAND_URL + "?" + urlencode(query)
                        writer.writerow((f"{robot}__{task}__{mode}", wrist, link + "&lang=en", link + "&lang=zh"))

    with (target / "benchmarks.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(("suite", "task", "native_id", "protocol", "seed", "feedback", "wrist", "url", "url_zh", "robot"))
        for file in sorted((media / "benchmarks").glob("*.json.gz")):
            if file.name.endswith("-visuals.json.gz") or file.name.startswith(("robopianist-", "myo-")):
                continue
            cfg = json.loads(gzip.decompress(file.read_bytes()))
            suite, task = cfg["id"].split("-", 1)
            assert suite == cfg["suite"] and file.name == cfg["id"] + ".json.gz"
            assert (file.parent / (cfg["model"] + ".mjb.gz")).is_file()
            if suite == "dexjoco":
                assert (file.parent / "dex340.wasm.gz").is_file()
                assert (file.parent / "dexjoco-visuals.json.gz").is_file()
                for geom in cfg["geoms"]:
                    if geom.get("texture"):
                        assert (file.parent / geom["texture"]).is_file()
            protocol = "web-adaptation" if suite == "bench2dex" else "fixed-reset-first-success"
            modes = WRIST if cfg["hands"][0].get("bounds") else ("sliders", "jog", "keys", "drag", "pose", "path")
            if suite == "dexjoco":
                modes = (*modes, "dexrua", "cockpit")
            for mode in FEEDBACK:
                for wrist in modes:
                    query = {"suite": suite, "task": task, "mode": mode, "wrist": wrist}
                    link = HAND_URL + "?" + urlencode(query)
                    writer.writerow((suite, task, cfg["native"], protocol, cfg.get("seed", ""), mode, wrist,
                                     link + "&lang=en", link + "&lang=zh",
                                     {"adroit": "adroit", "shadow": "shadow", "dexjoco": "panda-allegro",
                                      "bench2dex": "revo-dual"}[suite]))
        for robot in HANDS:
            for task in ("rotate_knob", "lift_kettle_lid", "lift_pot_lid", "double_dice_reorient", "type_text", "dj_turntable", "install_dimm_power_on", "coffee_handle_turn", "open_stapler", "insert_peg", "plug_charger", "insert_pen", "insert_pipette", "power_drill", "pan_to_stove", "hammer", "cup_hang", "pour_can", "kettle_pour", "set_table", "arrange_condiments", "pack_groceries", "kitchen", "stack_blocks", "tray_carry", "lift_carton", "carry_dutch_oven"):
                for mode in FEEDBACK:
                    controls = (*WRIST, "dock", "tacdive", "direct", "workbench")
                    if task in {"arrange_condiments", "set_table", "pack_groceries", "pan_to_stove"}:
                        controls += ("dock-pair", "tacdive-pair", "direct-pair", "workbench-pair")
                    if task in {"rotate_knob", "power_drill", "insert_pipette", "insert_peg", "plug_charger"}:
                        controls += ("dock-left", "tacdive-left", "direct-left", "workbench-left")
                    for wrist in controls:
                        protocol = {"pair": "roboui-bimanual-v1", "left": "roboui-left-v1"}.get(
                            wrist.partition("-")[2], "roboui-adaptation-v1")
                        query = {"suite": "revobench", "robot": robot, "task": task, "mode": mode, "wrist": wrist}
                        link = HAND_URL + "?" + urlencode(query)
                        writer.writerow(("revobench", task, task, protocol, "", mode, wrist,
                                         link + "&lang=en", link + "&lang=zh", robot))

        piano = media / "benchmarks"
        scores = json.loads(gzip.decompress((piano / "robopianist-scores.json.gz").read_bytes()))
        assert (piano / "recital-visuals.json.gz").is_file()
        for task, song in scores.items():
            model = "robopianist-" + song["config"]
            cfg = json.loads(gzip.decompress((piano / (model + ".json.gz")).read_bytes()))
            assert cfg["model"] == model and (piano / (model + ".mjb.gz")).is_file()
            for mode in FEEDBACK:
                for wrist in ("piano", "sliders"):
                    query = {"suite": "robopianist", "task": task, "mode": mode, "wrist": wrist}
                    link = HAND_URL + "?" + urlencode(query)
                    writer.writerow(("robopianist", task, song["native"], "midi-frame-f1", cfg["seed"], mode,
                                     wrist, link + "&lang=en", link + "&lang=zh", "shadow-" + song["config"]))

        myo = json.loads(gzip.decompress((piano / "myo-catalog.json.gz").read_bytes()))
        assert (piano / "myo-visuals.json.gz").is_file()
        assert (piano / "myo-excitation.json.gz").is_file()
        for task, item in myo.items():
            model = "myo-" + task
            cfg = json.loads(gzip.decompress((piano / (model + ".json.gz")).read_bytes()))
            assert cfg["model"] == model and (piano / (model + ".mjb.gz")).is_file()
            assert all(cfg[key] == val for key, val in item.items())
            for mode in (("vision", "touch") if item["contact"] else ("vision",)):
                for wrist in ("synergy", "muscles"):
                    query = {"suite": "myosuite", "task": task, "mode": mode, "wrist": wrist}
                    link = HAND_URL + "?" + urlencode(query)
                    writer.writerow(("myosuite", task, item["native"], "myosuite-frame-solved", item["seed"],
                                     mode, wrist, link + "&lang=en", link + "&lang=zh", "myohand"))

        exam = json.loads((target / "benchmarks/exam/catalog.json").read_text())
        for entry in exam["entries"].values():
            task, robot = entry["task"], entry["hand"]
            native = "dexhand-" + task.replace("_", "-") + "-i00-privileged"
            for mode in FEEDBACK:
                for wrist in ("keys", "sliders"):
                    query = {"suite": "dexhand", "robot": robot, "task": task, "mode": mode, "wrist": wrist}
                    link = HAND_URL + "?" + urlencode(query)
                    writer.writerow(("dexhand", task, native, "efe-i00-web", "", mode, wrist,
                                     link + "&lang=en", link + "&lang=zh", robot))


def selection(items, default):
    groups = {}
    for row in items:
        if "family" in row and "native" not in row:
            key = FAMILIES[row["family"]]
            en = zh = row["name"]
        else:
            suite = row["suite"]
            key = (suite, suite) if suite == "robo-panda" or "native" in row else (suite + " inspired", suite + " 灵感任务")
            en, zh = row["en"], row["zh"]
            if row.get("variant"):
                label = suite + " · " + row["subset"]
                key = (label, label)
                width = 4 if row["variant"] == "lx" else 3
                en, zh = (f'{row["ordinal"]:0{width}d} · ' + row["objective"][lang] for lang in ("en", "zh"))
            elif row.get("family") == "lib":
                _, suite_id, number = row["id"].split("-")
                label = "LIBERO-" + suite_id.title()
                key = (label, label)
                en, zh = (number + " · " + row["objective"][lang] for lang in ("en", "zh"))
        selected = " selected" if row["id"] == default else ""
        if "native" in row and row.get("arms") != 2:
            selected += " data-single"
        groups.setdefault(key, []).append(
            f'<option value="{row["id"]}" data-zh="{escape(zh)}"{selected}>{escape(en)}</option>'
        )
    return "\n".join(f'<optgroup label="{escape(en)}" data-zh="{escape(zh)}">'
                     + "".join(rows) + "</optgroup>" for (en, zh), rows in groups.items())


def build_worlds(source, target):
    path = source / "mujoco"
    manifest = json.loads((path / "packs/index.json").read_text())
    goals = json.loads((path / "goals.json").read_text())
    if set(goals) != {row["id"] for row in manifest["tasks"]}:
        raise ValueError("Provide a task goal for each native reset")
    out = target / "worlds"
    out.mkdir(exist_ok=True)
    hashes = {}
    for name, info in manifest["files"].items():
        if not re.fullmatch("[a-z0-9-]+", name):
            raise ValueError("Unsafe pack name")
        blob = (path / "packs" / (name + ".pack")).read_bytes()
        sha = hashlib.sha256(blob).hexdigest()
        if sha != info["sha256"] or len(blob) != info["bytes"]:
            raise ValueError(f"Corrupt robot pack: {name}")
        hashes[name] = sha
        (out / (name + ".pack")).write_bytes(blob)
    # Reuse the exact browser physics and Three.js versions in the pinned
    # robo-panda bundle without downloading the two-arm scene for other suites.
    raw = gzip.decompress((source / "vendor/panda/payload.gz").read_bytes())
    n = struct.unpack_from("<I", raw)[0]
    components = json.loads(raw[4:4+n])[:2]
    assert [k for k, size in components] == ["engine", "three"]
    header = json.dumps(components).encode()
    length = sum(size for key, size in components)
    runtime = gzip.compress(struct.pack("<I", len(header)) + header + raw[4+n:4+n+length], mtime=0)
    (out / "runtime.pack").write_bytes(runtime)
    hashes["runtime"] = hashlib.sha256(runtime).hexdigest()
    # Only load the runtime pinned by the selected suite. Other suites keep
    # the 3.3.8 engine from the original robo-panda bundle.
    pins = json.loads((source / "sources.json").read_text())
    for label, version in [("runtime-370", "3.7.0"), ("runtime-390", "3.9.0"), ("runtime-3170", "3.17.0"), ("runtime-410", "4.1.0")]:
        vendor = source / "vendor" / ("mujoco-" + version)
        binaries = {}
        files = pins["mujoco-" + version]["files"]
        for ext in ("js", "wasm"):
            sha = files["mujoco." + ext]
            binary = gzip.decompress((vendor / f"mujoco.{ext}.gz").read_bytes())
            if hashlib.sha256(binary).hexdigest() != sha:
                raise ValueError(f"Unrecognized MuJoCo runtime: {ext}")
            binaries["engine" if ext == "js" else "wasm"] = binary
        binaries["three"] = raw[4+n+components[0][1]:4+n+length]
        header = json.dumps([(k, len(v)) for k, v in binaries.items()]).encode()
        bundle = gzip.compress(struct.pack("<I", len(header)) + header + b"".join(binaries.values()), mtime=0)
        (out / (label + ".pack")).write_bytes(bundle)
        hashes[label] = hashlib.sha256(bundle).hexdigest()
    worlds = []
    for item in manifest["tasks"]:
        goal = goals[item["id"]]
        keys = [item["id"], item["family"], item.get("runtime", "runtime"), *item.get("assets", [])]
        assert len(set(keys)) == len(keys) and all(k in hashes for k in keys)
        assert not re.search(r"[\u3400-\u9fff]", goal["en"])
        worlds.append(dict(**item, en=item["native"], zh=item["native"], object=goal["object"],
                           objective={"en": goal["en"], "zh": goal["zh"]}))
    return worlds, hashes


def build_cases(source, target, panels):
    text = (target / "controls.js").read_text(encoding="utf-8").strip()
    controls = json.loads(text.removeprefix("export const controls = ").removesuffix(";"))
    tasks = json.loads((source / "tasks.json").read_text(encoding="utf-8"))
    worlds, hashes = build_worlds(source, target)
    tasks.extend(worlds)
    data = json.dumps({"tasks": tasks, "hashes": hashes}, ensure_ascii=False, separators=(",", ":"))
    (target / "catalog.js").write_text("export default " + data + ";\n", encoding="utf-8")
    for items in (controls, tasks):
        ids = {entry["id"] for entry in items}
        if len(ids) != len(items) or not all(re.fullmatch(r"[a-z0-9-]+", k) for k in ids):
            raise ValueError("Invalid or duplicate playground identifiers")
        if any(not entry[lang].strip() for lang in ("en", "zh") for entry in items):
            raise ValueError("Every entry needs both languages")
        for entry in items:
            if re.search(r"[\u3400-\u9fff\uf900-\ufaff]", entry["en"]):
                raise ValueError(f"Non-English prompt or title in {entry['id']}")
    if {row["id"] for row in controls} != panels | {"rp-xyz", "rp-drag"}:
        raise ValueError("Interface choices do not match panel files")
    def available(task, panel):
        return "native" not in task or not panel["id"].startswith("rp-")

    case_count = sum(available(t, c) for t in tasks for c in controls)
    dest = target.parent / "index.html"
    page = dest.read_text(encoding="utf-8")
    page = page.replace("{{task_count}}", f"{len(tasks):,}").replace("{{case_count}}", f"{case_count:,}")
    page = page.replace("{{interface_count}}", str(len(controls))).replace("{{shared_count}}", str(len(panels)))
    page = swap(page, "<!-- task-options -->", selection(tasks, "lift"))
    page = swap(page, "<!-- ui-options -->", selection(controls, "rp-xyz"))
    dest.write_text(page, encoding="utf-8")
    with (target / "cases.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(("case_id", "task_id", "task", "interface_id", "interface", "url", "url_zh"))
        for task in tasks:
            for panel in controls:
                t, p = task["id"], panel["id"]
                if not available(task, panel):
                    continue
                params = {"task": t, "ui": p}
                if "native" not in task or task.get("arms") == 2:
                    params["arm"] = "left"
                link = PLAY_URL + "?" + urlencode(params)
                writer.writerow((f"{t}__{p}", t, task["en"], p, panel["name"], link + "&lang=en", link + "&lang=zh"))


def check_sources(source, pins, credits):
    hashes = set()
    for name, pin in pins.items():
        if not re.fullmatch("[0-9a-f]{40}", pin["commit"]) or pin["commit"] not in credits:
            raise ValueError(f"Missing source notice for {name}")
        hashes.update(pin["files"].values())
    # These files are included verbatim. The large Panda payload is checked
    # against its original HTML after it is reassembled below.
    for path in (source / "vendor").glob("*/*"):
        if path.parent.name == "panda":
            continue
        data = path.read_bytes()
        if path.suffix == ".gz":
            data = gzip.decompress(data)
        if hashlib.sha256(data).hexdigest() not in hashes:
            raise ValueError(f"Unknown upstream dependency {path}")


def assemble(root: Path, out: Path):
    source = root / "playground"
    target = out / "blog/roboui/play"
    # Copy the unexpanded HTML on each invocation, including standalone rebuilds.
    shutil.copytree(root / "web/blog", out / "blog", dirs_exist_ok=True)
    build_hands(source, target.parent / "hand")
    layout = target / "panels"
    layout.mkdir(parents=True, exist_ok=True)

    def include(match):
        path = (source / match.group(1)).resolve()
        if not path.is_relative_to(source):
            raise ValueError("Unexpected layout path")
        if path.name.endswith(".obj.gz"):
            return json.dumps(gzip.decompress(path.read_bytes()).decode())
        return path.read_text(encoding="utf-8")

    pins = json.loads((source / "sources.json").read_text())
    check_sources(source, pins, (target.parent / "credits.txt").read_text(encoding="utf-8"))
    panels = {f.stem for f in (source / "layouts").glob("*.html")}
    # Timed Waypoints is an in-house implementation. No third-party files.
    if panels != (pins.keys() - {"robopanda", "mujoco-3.7.0", "mujoco-3.9.0", "mujoco-3.17.0", "mujoco-4.1.0"}) | {"timed"}:
        raise ValueError("Each panel requires a source attribution")
    build_cases(source, target, panels)
    for name in sorted(panels | {"gumi-arm"}):
        layout_path = source / ("mujoco/gumi.html" if name == "gumi-arm" else f"layouts/{name}.html")
        html = layout_path.read_text(encoding="utf-8")
        html = INCLUDE.sub(include, html)
        if "<!-- inline " in html or "localhost:" in html or "127.0.0.1" in html:
            raise ValueError(f"Unresolved panel dependencies in {name}")
        html = swap(html, "<html>", '<html lang="en">')
        html = swap(html, "<head>", "<head>" + TAG + NOTICE)
        (layout / f"{name}.html").write_text(html, encoding="utf-8")

    vendor = source / "vendor/panda"
    html = (vendor / "sim.html").read_text(encoding="utf-8")
    pack = base64.b64encode((vendor / "payload.gz").read_bytes()).decode()
    html = swap(html, "__PANDA_PACK__", pack)
    if hashlib.sha256(html.encode()).hexdigest() != pins["robopanda"]["files"]["sim.html"]:
        raise ValueError("robo-panda checksum does not match the pinned source")
    css = (source / "engine.css").read_text(encoding="utf-8")
    common = (source / "common.js").read_text(encoding="utf-8")
    timeline = (source / "timeline.mjs").read_text(encoding="utf-8")
    common += swap(timeline, "export { timedPath, timedServo };", "")
    common += (source / "timed-player.js").read_text(encoding="utf-8")
    bridge = common + (source / "engine.js").read_text(encoding="utf-8")
    # This Emscripten build creates JS function wrappers for MuJoCo bindings.
    # Keep that permission in the opaque, network-disabled physics sandbox.
    engine_tag = TAG.replace("'wasm-unsafe-eval'", "'unsafe-eval'")
    html = swap(html, "<head>", "<head>" + engine_tag + NOTICE)
    html = swap(html, "</head>", "<style>" + css + "</style></head>")
    # The search string versions the engine. Case settings belong to the fragment.
    html = swap(html, "location.search||(location.hash||'').slice(1)",
                "(location.hash||'').slice(1)||location.search")
    html = swap(html, "main().catch(failed)", bridge)
    html = swap(html, "function advance(){", "function advance(){activeTimeline?.beforeStep();")
    # Read the sample the referee just evaluated, not a later rendering tick.
    html = swap(html, "observeLite(hits,x);return",
                "observeLite(hits,x);if(catalog[trial.k].holding)sampleLift(hits[0]);return")
    # External controls have their own camera feeds. The physics clock and
    # referee still advance when the native viewport is behind another UI.
    html = swap(html, "if(count)render();", "if(count && !externalPanel())render();")
    html = swap(html, "renderer.setScissorTest(true);renderer.shadowMap.needsUpdate=true;",
                "renderer.shadowMap.needsUpdate=true;if(externalPanel())return;renderer.setScissorTest(true);")
    (target / "sim.html").write_text(html, encoding="utf-8")
    modules = ["physics.mjs", "scene.js", "adapter.js"]
    world = "\n".join((source / "mujoco" / file).read_text(encoding="utf-8") for file in modules)
    world = swap(world, "import {alohaDriver} from './aloha.mjs';", (source / "mujoco/aloha.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {fruitDriver} from './fruit.mjs';", (source / "mujoco/fruit.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {contactDriver} from './contact4.mjs';", (source / "mujoco/contact4.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {deskDriver} from './desk.mjs';", (source / "mujoco/desk.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {ogDriver} from './og.mjs';", (source / "mujoco/og.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {nexusDriver} from './nexus.mjs';", (source / "mujoco/nexus.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {robopalDriver} from './robopal.mjs';", (source / "mujoco/robopal.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {lowcostDriver} from './lowcost.mjs';", (source / "mujoco/lowcost.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {oscDriver} from './osc.mjs';", (source / "mujoco/osc.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {geoState} from './geomotion.mjs';", (source / "mujoco/geomotion.mjs").read_text(encoding="utf-8"))
    world = swap(world, "import {hilDriver} from './hil.mjs';", (source / "mujoco/hil.mjs").read_text(encoding="utf-8"))
    shell = ('<!doctype html><html lang="en"><head><meta charset="utf-8">' + engine_tag + NOTICE +
             '<title>MuJoCo</title></head><body><script type="module">\n' +
             common + world + '\n</script></body></html>')
    (target / "mujoco.html").write_text(shell, encoding="utf-8")
    print(f"Built browser simulator with {len(panels)} adapted panels and both native controls")


if __name__ == "__main__":
    base = Path(__file__).resolve().parents[1]
    assemble(base, base / "_build/site")
