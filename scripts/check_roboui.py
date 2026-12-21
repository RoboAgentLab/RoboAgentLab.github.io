"""Check a built Pages artifact without needing a model, GPU or server."""
import csv
import gzip
import hashlib
import json
import re
from html.parser import HTMLParser
from itertools import product
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from roboui import EXERCISES, FEEDBACK, HANDS, HAND_URL, PLAY_URL, WRIST


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.path = path
        self.links = []
        self.pickers = {}
        self.select = None
        self.ids = set()
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            assert attrs["id"] not in self.ids, (self.path, attrs["id"])
            self.ids.add(attrs["id"])
        if tag == "select" and "name" in attrs:
            self.select = self.pickers[attrs["name"]] = set()
        if tag == "option" and self.select is not None:
            assert attrs["value"] not in self.select
            self.select.add(attrs["value"])
        for key in ("href", "src", "action", "poster"):
            if key in attrs:
                self.links.append(attrs[key])
        for key in ("data-view", "data-scene"):
            if key in attrs:
                self.links.append(("roboui/" if key == "data-scene" else "") + attrs[key] + ".png")

    def handle_endtag(self, tag):
        if tag == "select":
            self.select = None


def check_films(article):
    """Guard the published evidence and replay links separately from live results."""
    folder = article.path.parent / "demos"
    text = article.path.read_text()
    names = re.findall(r'data-chapter="([^"]+)" data-frame="(\d+)"', text)
    assert [s for s, frame in names] == re.findall(r'data-notes="([^"]+)"', text)
    assert len(set(s for s, _ in names)) == 10
    for cut, prefix, count in (("side-by-side", "pair-", 3), ("tasks", "task-", 7)):
        times = [int(n) for key, n in names if key.startswith(prefix)]
        assert len(times) == count and times == sorted(set(times)) and times[0] == 0
        vtt = (folder / f"{cut}.vtt").read_text()
        stamps = re.findall(r"^00:(\d\d):([\d.]+) -->", vtt, flags=re.M)
        assert times == [round(24 * (60 * int(m) + float(s))) for m, s in stamps]
        assert (folder / f"{cut}.mp4").is_file() and (folder / f"{cut}.jpg").is_file()
    assert len({link for link in article.links if link.startswith("demos/full/")}) == 11

    def read(name):
        with (folder / f"{name}.csv").open(encoding="utf-8") as handle:
            return list(csv.DictReader(handle))

    paired, examples, clicks = map(read, ("hand-console-graspdock", "on-screen", "clicks"))
    tasks = set(record["task"] for record in paired)
    assert len(tasks) == 23 and len(paired) == 92
    methods = ("Hand Console", "GraspDock")
    assert {(r["task"], r["feedback"], r["ui"]) for r in paired} == set(product(tasks, FEEDBACK, methods))
    assert all(r["score"] in ("0", "100") for r in paired)
    for method in methods:
        wins = sum(r["score"] == "100" for r in paired if r["ui"] == method)
        assert f"{wins} / 46 <b>{wins / 46:.1%}</b>" in text
    assert len(examples) == 6 and all(r["score"] == "100" for r in examples)
    for r in paired + examples:
        assert r["url"].startswith(HAND_URL)
        link = r["url"].split("/roboui/", 1)[1].removesuffix("&lang=en")
        assert link in article.links, link
    for r in examples:
        timestamps = [int(c["time_ms"]) for c in clicks if (c["task"], c["ui"]) == (r["task"], r["ui"])]
        assert len(timestamps) == int(r["clicks"]) and timestamps == sorted(timestamps)
        assert 0 <= timestamps[0] <= timestamps[-1] <= round(1000 * float(r["elapsed_s"]))



def check_exam(root, pairings):
    index = json.loads((root / "benchmarks/exam/catalog.json").read_text())
    media = root / "media/benchmarks/exam"
    tasks = {entry["task"] for entry in index["entries"].values()}
    assert len(tasks) == 30 and sum(entry["fixed"] for entry in index["entries"].values()) == 12
    assert set(index["entries"]) == {t + "-" + h for t, h in product(tasks, ("sharpa", "wuji"))}
    cases = [r for r in pairings if r["suite"] == "dexhand"]
    assert len(cases) == 240
    assert {(r["task"], r["robot"], r["feedback"], r["wrist"]) for r in cases} == set(
        product(tasks, ("sharpa", "wuji"), FEEDBACK, ("keys", "sliders")))
    for row in cases:
        assert row["protocol"] == "efe-i00-web" and not row["seed"]
        for col, lang in (("url", "en"), ("url_zh", "zh")):
            assert parse_qs(urlsplit(row[col]).query) == dict(suite=["dexhand"], robot=[row["robot"]],
                task=[row["task"]], mode=[row["feedback"]], wrist=[row["wrist"]], lang=[lang])
    expected = {index["kernel"], index["binding"]}
    for key, entry in index["entries"].items():
        assert key == entry["id"]
        expected.update([entry["reset"], *entry["model"], *entry["render"]])
    assert expected == set(index["assets"]) == {f.name for f in media.glob("*.gz")}
    for key, (digest, size, packed) in index["assets"].items():
        data = (media / key).read_bytes()
        assert len(data) == packed, key
        raw = gzip.decompress(data)
        assert len(raw) == size and hashlib.sha256(raw).hexdigest() == digest, key
    for folder, hashes in (("art", index["art"]), ("py", json.loads((media / "py/hashes.json").read_text()))):
        for name, digest in hashes.items():
            assert hashlib.sha256((media / folder / name).read_bytes()).hexdigest() == digest, name
    assert index["source"] in (media / "credits.txt").read_text()
    assert (media / "py/python_stdlib.zip").is_file()


def check_hands(hand):
    assert {"task", "robot", "mode", "preview", "copy", "finish", "stage", "curve", "maps"} <= hand.ids
    assert hand.pickers == {"robot": set(HANDS), "task": set(EXERCISES) | {"probes"}, "mode": set(FEEDBACK)}
    for file in [*hand.path.parent.glob("*.js"), *(hand.path.parent / "benchmarks").rglob("*.js")]:
        if file.name == "mj.js" and file.parent.name == "exam":
            continue
        script = file.read_text(encoding="utf-8")
        for path in re.findall(r"(?:from |new URL\()['\"]([.][^'\"]+)['\"]", script):
            target = file.parent / urlsplit(path).path
            if path.endswith(("/exam/py/", "/exam/art/")):
                assert target.is_dir(), path
                continue
            if path.endswith("/"):
                target /= "index.html"
            assert target.is_file(), path
    with hand.path.with_name("cases.csv").open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    expected = set(product(HANDS, EXERCISES, FEEDBACK))
    assert len(rows) == len(expected) == 30
    for row in rows:
        robot, task, mode = row["robot_id"], row["task_id"], row["feedback"]
        expected.remove((robot, task, mode))
        assert row["robot"] == HANDS[robot] and row["case_id"] == f"{robot}__{task}__{mode}"
        for key, lang in (("url", "en"), ("url_zh", "zh")):
            assert row[key] == f"{HAND_URL}?robot={robot}&task={task}&mode={mode}&lang={lang}"
    assert not expected
    with hand.path.with_name("wrist.csv").open(encoding="utf-8", newline="") as f:
        desk = list(csv.DictReader(f))
    supported = [r["case_id"] for r in rows if r["task_id"] != "pose"]
    assert len(desk) == len(supported) * len(WRIST)
    assert {(r["case_id"], r["wrist"]) for r in desk} == set(product(supported, WRIST))
    for r in desk:
        robot, task, mode = r["case_id"].split("__")
        for col, lang in (("url", "en"), ("url_zh", "zh")):
            assert r[col] == f'{HAND_URL}?robot={robot}&task={task}&mode={mode}&wrist={r["wrist"]}&lang={lang}'
    with hand.path.with_name("benchmarks.csv").open(encoding="utf-8", newline="") as f:
        pairings = list(csv.DictReader(f))
    assert len({r["url"] for r in pairings}) == len(pairings)
    assert len({r["url_zh"] for r in pairings}) == len(pairings)
    tasks = {(r["suite"], r["task"]) for r in pairings}
    assert {("bench2dex", "79"), ("shadow", "reach"), ("adroit", "door"),
            ("dexjoco", "bimanual_unlock_ipad"), ("dexjoco", "click_mouse")} <= tasks
    assert sum(s == "dexjoco" for s, _ in tasks) == 11
    adapted = [r for r in pairings if r["suite"] == "revobench"]
    coordinated = [r for r in adapted if r["wrist"].endswith("-pair")]
    left = [r for r in adapted if r["wrist"].endswith("-left")]
    adapted = [r for r in adapted if not r["wrist"].endswith(("-pair", "-left"))]
    assert {(r["task"], r["robot"], r["feedback"], r["wrist"]) for r in left} == set(product(
        ("rotate_knob", "power_drill", "insert_pipette", "insert_peg", "plug_charger"), HANDS, FEEDBACK, ("dock-left", "tacdive-left", "direct-left", "workbench-left")))
    assert len(left) == 120
    assert {(r["task"], r["robot"], r["feedback"], r["wrist"]) for r in coordinated} == set(product(
        ("arrange_condiments", "set_table", "pack_groceries", "pan_to_stove"), HANDS, FEEDBACK, ("dock-pair", "tacdive-pair", "direct-pair", "workbench-pair")))
    assert len(coordinated) == 96
    for r in coordinated + left:
        assert r["protocol"] == ("roboui-left-v1" if r["wrist"].endswith("-left") else "roboui-bimanual-v1")
        for key, lang in (("url", "en"), ("url_zh", "zh")):
            assert parse_qs(urlsplit(r[key]).query) == {
                "suite": ["revobench"], "robot": [r["robot"]], "task": [r["task"]],
                "wrist": [r["wrist"]], "mode": [r["feedback"]], "lang": [lang]}
    assert all(r["protocol"] == "roboui-adaptation-v1" and parse_qs(urlsplit(r["url"]).query)["robot"] == [r["robot"]]
               for r in adapted)
    assert {(r["task"], r["robot"], r["feedback"], r["wrist"]) for r in adapted} == set(
        product(("rotate_knob", "lift_kettle_lid", "lift_pot_lid", "double_dice_reorient", "type_text", "dj_turntable", "install_dimm_power_on", "coffee_handle_turn", "open_stapler", "insert_peg", "plug_charger", "insert_pen", "insert_pipette", "power_drill", "pan_to_stove", "hammer", "cup_hang", "pour_can", "kettle_pour", "set_table", "arrange_condiments", "pack_groceries", "kitchen", "stack_blocks", "tray_carry", "lift_carton", "carry_dutch_oven"), HANDS, FEEDBACK, (*WRIST, "dock", "tacdive", "direct", "workbench")))
    piano = [r for r in pairings if r["suite"] == "robopianist"]
    assert len(piano) == 40 and len({r["native_id"] for r in piano}) == 10
    assert all(r["protocol"] == "midi-frame-f1" for r in piano)
    assert {(r["task"], r["feedback"], r["wrist"]) for r in piano} == set(
        product(("twinkle", "c-major", "c-major-duet", "d-major", "d-major-duet", "chords",
                 "twinkle-rousseau", "nocturne", "twinkle-left", "twinkle-right"), FEEDBACK, ("piano", "sliders")))
    myo = [r for r in pairings if r["suite"] == "myosuite"]
    assert len(myo) == 68 and len({r["native_id"] for r in myo}) == 24
    assert all(r["protocol"] == "myosuite-frame-solved" and r["robot"] == "myohand" for r in myo)
    myo_tasks = {r["task"] for r in myo}
    assert len(myo_tasks) == 24
    assert {(r["task"], r["feedback"], r["wrist"]) for r in myo} == {
        (key, mode, control) for key in myo_tasks for control in ("synergy", "muscles")
        for mode in (("vision",) if key.startswith(("reach-", "pose-")) else FEEDBACK)
    }
    check_exam(hand.path.parent, pairings)
    for suite, task in tasks:
        if suite in ("dexhand", "robopianist", "myosuite"):
            continue
        for mode in FEEDBACK:
            wrists = {r["wrist"] for r in pairings if (r["suite"], r["task"], r["feedback"]) == (suite, task, mode)}
            assert {"jog", "keys", "drag", "pose", "sliders", "path"} <= wrists
            if suite in ("bench2dex", "dexjoco"):
                assert {"gizmo", "point"} <= wrists
            if suite == "dexjoco":
                assert {"dexrua", "cockpit"} <= wrists
    print(f"Verified {len(rows)} hand cases, {len(desk)} tabletop wrist combinations, two probe modes, {len(tasks)} suite tasks and {len(pairings)} pairings")
    return pairings


def check(site):
    blog = site / "blog"
    play = blog / "roboui/play"
    index, article, app = [Page(p / "index.html") for p in (blog, play.parent, play)]
    hand = Page(play.parent / "hand/index.html")
    pairings = check_hands(hand)
    check_films(article)
    listing = index.path.read_text(encoding="utf-8")
    assert not index.pickers and "<form" not in listing and "<video" not in listing
    assert listing.count("<article") == 1 and index.links.count("roboui/") == 1
    assert not any("roboui/play/" in url or "roboui/hand/" in url for url in index.links)
    assert {"arms", "hands", "choose", "recordings", "results"} <= article.ids
    assert {"hand/?robot=revo&task=pose", "hand/?robot=revo&task=probes", "hand/?robot=sharpa&task=gentle"} <= set(article.links)
    body = article.path.read_text(encoding="utf-8")
    lead = body.split('<header class="lead">', 1)[1].split("</header>", 1)[0]
    assert body.index(lead) < body.index('id="recordings"')
    assert lead.count('class="launch-roboui"') == body.count('class="launch-roboui"') == 1
    assert 'href="play/?task=lift&amp;ui=rp-xyz&amp;arm=left"' in lead
    assert not re.search(r"<p\b", lead) and lead.index("</h1>") < lead.index('id="choose"')
    assert "Launch RoboUI" in lead and "启动 RoboUI" in lead
    assert not article.pickers and "<form" not in body
    assert not any(name in body for name in ("launch-take", "view-open", "action primary"))
    # The playground is the single source of task and interface choices.
    catalog = json.loads((play / "catalog.js").read_text().removeprefix("export default ").strip().removesuffix(";"))
    controls = json.loads((play / "controls.js").read_text().removeprefix("export const controls = ").strip().removesuffix(";"))
    tasks = {row["id"] for row in catalog["tasks"]}
    panels = {row["id"] for row in controls}
    assert len(panels) == len(controls) == 21 and {"timed", "rp-xyz"} <= panels
    assert f"{len(panels)} interfaces" in body and "lift" in tasks
    single = {t["id"] for t in catalog["tasks"] if "native" in t}
    variants = {
        "lplus": ("LIBERO-Plus · Layouts", 777), "perm": ("LIBERO-PeRM · Task SR", 260),
        "pro2": ("LIBERO-Pro2.0 · Static", 455), "vpro": ("LIBERO-VPro · Physical", 668),
        "lpro": ("LIBERO-PRO", 285), "boss": ("BOSS", 99), "lgap": ("LangGap", 52),
        "lx": ("LIBERO-X", 2538), "soma": ("RoboHarness · SOMA", 4), "lood": ("LIBERO-OOD", 30),
        "lcf": ("LIBERO-CF", 29), "l10r": ("LIBERO-10-R", 41), "locc": ("LIBERO-Occ", 37),
    }
    extras = sum(n for _, n in variants.values())
    lowcost = [t for t in catalog["tasks"] if t.get("family") == "lowcost"]
    assert len(lowcost) == 4 and {t["native"] for t in lowcost} == {
        "ReachCube-v0", "PushCube-v0", "PickPlaceCube-v0", "StackTwoCubes-v0"}
    assert all(t["runtime"] == "runtime-3170" and t["maxSteps"] == 50 and t["seed"] == 42
               and t["successMode"] == "terminal" for t in lowcost)
    assert {t["id"] for t in lowcost if t["hasGrip"]} == {"lowcost-pick", "lowcost-stack"}
    robopal = [t for t in catalog["tasks"] if t.get("family") == "robopal"]
    assert len(robopal) == 5 and {t["native"] for t in robopal} == {
        "PickAndPlace-v1", "MultiCubeStack-v1", "Drawer-v1", "LockedCabinet-v1", "DrawerBox-v1"}
    assert all(t["maxSteps"] == 50 and t["seed"] == 42 and t["hasGrip"] for t in robopal)
    assert {t["id"] for t in robopal if t["successMode"] == "all-flags"} == {"robopal-box", "robopal-cabinet"}
    contact = [t for t in catalog["tasks"] if t.get("family") == "contact4"]
    assert len(contact) == 4 and {t["native"] for t in contact} == {"stack", "place", "pivot", "wipe"}
    assert all(t["hasGrip"] == (t["native"] != "wipe") and t["rotation"] and
               t["successMode"] == "terminal" and t["seed"] == 0 for t in contact)
    fruit = [t for t in catalog["tasks"] if t.get("family") == "fruit"]
    assert len(fruit) == 2 and {t["native"] for t in fruit} == {"PickStrawbEnv-v1", "PickMultiStrawbEnv-v1"}
    assert all(t["maxSteps"] == 1000 and t["rotation"] and t["hasGrip"] and
               t["runtime"] == "runtime-3170" and t["successMode"] == "first-hit" for t in fruit)
    aloha = [t for t in catalog["tasks"] if t.get("family") == "aloha"]
    assert len(aloha) == len({t["native"] for t in aloha}) == 20
    assert {"DrawerOpen", "LaptopClose", "MarkerRemoveLid", "BowlOnRack", "BlocksSpelling",
            "HandOverPen", "HandOverBanana", "TowelFoldInHalf", "DesktopWrapHeadphone"} <= {t["native"] for t in aloha}
    assert sum(t["native"].startswith("ToolsPlace") for t in aloha) == 8
    assert sum(t["native"].startswith("DiningPlace") for t in aloha) == 3
    assert all(t["arms"] == 2 and t["maxSteps"] == 4000
               and t["runtime"] == ("runtime-410" if t["native"] == "DesktopWrapHeadphone" else "runtime-3170")
               and t["successMode"] == "first-hit" for t in aloha)
    geo = [t for t in catalog["tasks"] if t.get("family") == "geomotion"]
    assert len(geo) == len({t["native"] for t in geo}) == 36
    assert {t["id"] for t in geo} == {f"geo-{i:02d}" for i in range(36)}
    assert len({t["series"] for t in geo}) == len({t["seriesZh"] for t in geo}) == 9
    assert {t["process"] for t in geo} == {"bar_gate", "book_slot", "bottle_shelf", "plate_detour",
                                         "bowl_drawer", "mug_cupboard", "mango_decor", "mango_safety"}
    assert all(t["suite"] == "LIBERO-GeoMotion" and t["runtime"] == "runtime-370" and
               t["hasGrip"] and t["rotation"] and t["maxSteps"] == 4000 and
               t["successMode"] == "terminal" and t["seed"] == 0 for t in geo)
    dual = {t["id"] for t in aloha}
    additional = extras + len(lowcost) + len(robopal) + len(contact) + len(fruit) + len(aloha) + len(geo)
    assert len(single) == 542 + additional and len(tasks) == 590 + additional
    assert len(catalog["tasks"]) == len(tasks)
    libero = [t for t in catalog["tasks"] if t.get("family") == "lib"]
    original = [t for t in libero if not t.get("variant")]
    assert len(original) == len({t["native"] for t in original}) == 130
    seen = set()
    for variant, (name, size) in variants.items():
        group = [t for t in libero if t.get("variant") == variant]
        assert len(group) == len({t["native"] for t in group}) == size
        for i, task in enumerate(group, 1):
            sha = task["definitionSha256"]
            assert re.fullmatch(r"[a-f0-9]{64}", sha) and sha not in seen
            assert task["id"] == variant + "-" + sha[:14] and task["suite"] == name
            assert task["ordinal"] == i and task["subset"] and task["objective"]["en"]
            if variant in ("lx", "soma", "lcf", "locc"):
                reset = task.get("resetIndex", 0 if variant in ("lcf", "locc") else None)
                assert type(reset) is int and 0 <= reset < (10 if variant == "lx" else 50)
            elif variant == "vpro":
                assert task["condition"] == task["native"].split("/")[0]
                assert task["subset"].startswith(("D1 · ", "D4 · "))
                assert task["seed"] == 0 and 0 <= task["resetIndex"] < 10
                assert task["stabilization"] == (18 if task["condition"].startswith("D1.") else 0)
            elif variant in ("lplus", "pro2"):
                assert task["resetIndex"] == 0 and task["seed"] == (142 if variant == "pro2" else 0)
                assert task["stabilization"] == (10 if variant == "pro2" else 5)
                if variant == "pro2":
                    assert re.fullmatch(r"S(0[1-9]|1[0-2])", task["case"])
                    assert task["native"].endswith("/" + task["case"])
            elif variant in ("lood", "perm"):
                assert task["seed"] == 0 and "resetIndex" not in task
                if variant == "perm":
                    assert task["stabilization"] == 10
            seen.add(sha)
        if variant == "vpro":
            assert len({t["condition"] for t in group}) == 18
            assert sum(t["condition"].startswith("D1.") for t in group) == 237
            assert sum(t["condition"].startswith("D4.") for t in group) == 431
    assert len(seen) == extras and len(libero) == len(original) + extras
    assert all(t.get("rotation") and t["successMode"] == "terminal" for t in libero)
    suite = [t for t in catalog["tasks"] if t.get("family") == "suite"]
    assert len(suite) == len({t["native"] for t in suite}) == 11
    assert all(t.get("rotation") and t["successMode"] == "final" for t in suite)
    compo = [t for t in catalog["tasks"] if t.get("family") == "compo"]
    assert len(compo) == len({t["native"] for t in compo}) == 256
    assert len({t["robot"] for t in compo}) == 4
    assert all(t["rotation"] and t["maxSteps"] == 500 and t["seed"] == 0 for t in compo)
    zoo = [t for t in catalog["tasks"] if t.get("family") == "zoo"]
    assert len(zoo) == len({t["native"] for t in zoo}) == 12
    assert all(t.get("rotation") and t["successMode"] == "terminal" for t in zoo)
    hil = [t for t in catalog["tasks"] if t.get("family") == "hil"]
    assert {t["id"] for t in hil} == {"hil-pick", "hil-arrange"}
    assert all(t["maxSteps"] == 100 and not t.get("rotation") for t in hil)
    assert all(t["runtime"] == "runtime-390" for t in hil + suite)
    nexus = [t for t in catalog["tasks"] if t.get("family") == "nexus"]
    assert len(nexus) == len({t["native"] for t in nexus}) == 6
    assert all(t["runtime"] == "runtime-3170" and t["seed"] == 0 for t in nexus)
    assert all(t["maxSteps"] == (512 if t["id"] == "nexus-touch" else 1024) for t in nexus)
    for key in catalog["hashes"]:
        assert (play / "worlds" / (key + ".pack")).is_file()
    for page in (index, article, app, hand):
        for link in page.links:
            url = urlsplit(link)
            if url.scheme or url.netloc:
                continue
            path = (page.path.parent / url.path).resolve() if url.path else page.path
            assert path.is_relative_to(site), link
            if path.is_dir():
                path = path / "index.html"
            assert path.is_file(), (page.path, link)
            if path == page.path and url.fragment:
                assert url.fragment in page.ids, link
            if path == hand.path and url.query:
                params = parse_qs(url.query)
                if "suite" in params:
                    fields = {"suite": "suite", "task": "task", "mode": "feedback", "wrist": "wrist", "robot": "robot"}
                    assert any(all(key not in params or row[col] == params[key][0] for key, col in fields.items())
                               for row in pairings), link
                    continue
                for name in ("robot", "task", "mode"):
                    assert name not in params or params[name][0] in hand.pickers[name], link
                if params.get("task") == ["probes"]:
                    assert params.get("robot") != ["sharpa"]
            if path == app.path and url.query:
                params = parse_qs(url.query)
                assert params["ui"][0] in panels and params["task"][0] in tasks, link
    assert {"panel", "task", "suite", "copy", "inspect", "finish", "workspace", "back"} <= app.ids
    for name in ("index.html", "library.html", "docs/index.html"):
        assert "blog/" in (site / name).read_text(encoding="utf-8"), name
    frames = [play / "sim.html", play / "mujoco.html", play / "panels/gumi-arm.html"] + [
        play / "panels" / f"{p}.html" for p in panels if not p.startswith("rp-")
    ]
    for path in frames:
        html = path.read_text(encoding="utf-8")
        if path.parent == play / "panels":
            assert '<html lang="en">' in html, path
            assert not re.search(r"[\u3400-\u9fff\uf900-\ufaff]", html), path
        for marker in ("__PANDA_PACK__", "<!-- inline ", "127.0.0.1", "localhost:", "file:///"):
            assert marker not in html, (path, marker)
        assert "Content-Security-Policy" in html and "connect-src 'none'" in html, path
    with (play / "cases.csv").open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    expected = {(t, p) for t, p in product(tasks, panels) if t not in single or not p.startswith("rp-")}
    assert len(rows) == len(expected)
    assert f"{len(tasks):,} tasks" in article.path.read_text()
    assert f"{len(rows):,} pairings" in article.path.read_text()
    for row in rows:
        t, p = row["task_id"], row["interface_id"]
        expected.remove((t, p))
        assert row["case_id"] == f"{t}__{p}"
        for key, lang in (("url", "en"), ("url_zh", "zh")):
            arm = "" if t in single and t not in dual else "&arm=left"
            assert row[key] == f"{PLAY_URL}?task={t}&ui={p}{arm}&lang={lang}"
    assert not expected
    print(f"Verified links, {len(frames)} sandboxed frames and {len(rows)} bilingual cases")


if __name__ == "__main__":
    check(Path(__file__).resolve().parents[1] / "_build/site")
