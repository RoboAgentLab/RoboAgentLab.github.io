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


def selection(items, default):
    groups = {}
    for row in items:
        if "family" in row:
            key = FAMILIES[row["family"]]
            en = zh = row["name"]
        else:
            suite = row["suite"]
            key = (suite, suite) if suite == "robo-panda" else (suite + " inspired", suite + " 灵感任务")
            en, zh = row["en"], row["zh"]
        selected = " selected" if row["id"] == default else ""
        groups.setdefault(key, []).append(
            f'<option value="{row["id"]}" data-zh="{escape(zh)}"{selected}>{escape(en)}</option>'
        )
    return "\n".join(f'<optgroup label="{escape(en)}" data-zh="{escape(zh)}">'
                     + "".join(rows) + "</optgroup>" for (en, zh), rows in groups.items())


def build_cases(source, target, panels):
    text = (target / "controls.js").read_text(encoding="utf-8").strip()
    controls = json.loads(text.removeprefix("export const controls = ").removesuffix(";"))
    tasks = json.loads((source / "tasks.json").read_text(encoding="utf-8"))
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
    if (len(tasks), len(controls)) != (48, 20):
        raise ValueError("Update the article, case list and labels for the new catalog")
    for dest in (target.parent.parent / "index.html", target.parent / "index.html"):
        page = dest.read_text(encoding="utf-8")
        page = swap(page, "<!-- task-options -->", selection(tasks, "lift"))
        page = swap(page, "<!-- ui-options -->", selection(controls, "rp-xyz"))
        dest.write_text(page, encoding="utf-8")
    with (target / "cases.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(("case_id", "task_id", "task", "interface_id", "interface", "url", "url_zh"))
        for task in tasks:
            for panel in controls:
                t, p = task["id"], panel["id"]
                link = PLAY_URL + "?" + urlencode({"task": t, "ui": p, "arm": "left"})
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
    if panels != pins.keys() - {"robopanda"}:
        raise ValueError("Each panel requires a source attribution")
    build_cases(source, target, panels)
    for name in sorted(panels):
        html = (source / "layouts" / f"{name}.html").read_text(encoding="utf-8")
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
    bridge = (source / "engine.js").read_text(encoding="utf-8")
    # This Emscripten build creates JS function wrappers for MuJoCo bindings.
    # Keep that permission in the opaque, network-disabled physics sandbox.
    engine_tag = TAG.replace("'wasm-unsafe-eval'", "'unsafe-eval'")
    html = swap(html, "<head>", "<head>" + engine_tag + NOTICE)
    html = swap(html, "</head>", "<style>" + css + "</style></head>")
    # The search string versions the engine. Case settings belong to the fragment.
    html = swap(html, "location.search||(location.hash||'').slice(1)",
                "(location.hash||'').slice(1)||location.search")
    html = swap(html, "main().catch(failed)", bridge)
    # Read the sample the referee just evaluated, not a later rendering tick.
    html = swap(html, "observeLite(hits,x);return",
                "observeLite(hits,x);if(catalog[trial.k].holding)sampleLift(hits[0]);return")
    # External controls have their own camera feeds. The physics clock and
    # referee still advance when the native viewport is behind another UI.
    html = swap(html, "if(count)render();", "if(count && !externalPanel())render();")
    html = swap(html, "renderer.setScissorTest(true);renderer.shadowMap.needsUpdate=true;",
                "renderer.shadowMap.needsUpdate=true;if(externalPanel())return;renderer.setScissorTest(true);")
    (target / "sim.html").write_text(html, encoding="utf-8")
    print(f"Built browser simulator with {len(panels)} adapted panels and both native controls")


if __name__ == "__main__":
    base = Path(__file__).resolve().parents[1]
    assemble(base, base / "_build/site")
