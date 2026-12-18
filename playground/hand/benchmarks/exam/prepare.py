"""Assemble fresh EFE task directories from the exact upstream COPY lists."""
import argparse
import hashlib
import json
import shlex
import shutil
import subprocess
from pathlib import Path

from bundle import PIN


def within(parent, name):
    path = (parent / name).resolve()
    if not path.is_relative_to(parent.resolve()):
        raise ValueError(name)
    return path


def materialize(efe, output):
    # Sparse checkouts may have a different HEAD. Verify each file used
    # against the source tree rather than relying on the branch name.
    tree = subprocess.check_output(["git", "-C", str(efe), "ls-tree", "-rz", PIN, "--",
                                    "tasks/dexhand", "embodied_first_exam/benchmarks/dexhand"])
    expected = {path: meta.split()[2] for entry in tree.decode().split("\0") if entry
                for meta, path in [entry.split("\t", 1)]}

    def verify(item):
        for path in item.rglob("*") if item.is_dir() else [item]:
            if not path.is_file():
                continue
            content = path.read_bytes()
            digest = hashlib.sha1(b"blob %d\0" % len(content) + content).hexdigest()
            if expected.get(path.relative_to(efe).as_posix()) != digest:
                raise ValueError(f"Unrecognized input file {path} for {PIN}")
    shared = efe / "embodied_first_exam/benchmarks/dexhand"
    cases = sorted((efe / "tasks/dexhand").glob("dexhand-*-i00-privileged/environment"))
    assert len(cases) == 30
    output.mkdir(parents=True, exist_ok=False)
    for src in cases:
        verify(src)
        dest = output / src.parent.name
        shutil.copytree(src, dest, ignore=shutil.ignore_patterns("Dockerfile", "docker-compose.yaml"))
        dockerfile = (src / "Dockerfile").read_text().replace("\\\n", " ")
        for line in dockerfile.splitlines():
            if not line.startswith("COPY --from=ghcr.io/mll-lab-nu/efe:dexhand-files"):
                continue
            _, _, *files, target = shlex.split(line)
            assert target.startswith("/opt/tools/")
            for f in files:
                assert f.startswith("/privileged/")
                source = within(shared, f[1:])
                verify(source)
                d = within(dest, target[len("/opt/tools/"):])
                if source.is_dir():
                    shutil.copytree(source, d, dirs_exist_ok=True)
                else:
                    if target.endswith("/"):
                        d = d / source.name
                    d.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source, d)
        assert (dest / "runtime.py").is_file() and (dest / "instance.json").is_file()


def arm64(target, assets):
    # Opt in only for the exact, separately pinned architecture variant.
    pins = json.loads(Path(__file__).with_name("arm64.json").read_text())
    for name, expected in pins["tianji"].items():
        content = within(assets / "tianji", name).read_bytes()
        if len(content) != expected["bytes"] or hashlib.sha256(content).hexdigest() != expected["sha256"]:
            raise ValueError("Unexpected Tianji build for " + name)

    def update(path, data):
        path.write_text(json.dumps(data, indent=1))

    sweep = target / "dexhand-sweep-dustpan-i00-privileged/assets"
    ext = sweep / "external_assets.json"
    items = json.loads(ext.read_text())
    for item in items["files"]:
        if item["token"] == "TIANJI_ASSET_DIR" and item["path"] in pins["tianji"]:
            item.update(pins["tianji"][item["path"]])
    update(ext, items)
    manifest = sweep / "manifest.json"
    files = json.loads(manifest.read_text())
    assert ext.name in files["files"]
    files["files"][ext.name] = hashlib.sha256(ext.read_bytes()).hexdigest()
    update(manifest, files)
    pot = target / "dexhand-pot-shelf-transfer-i00-privileged/assets/manifest.json"
    data = json.loads(pot.read_text())
    for name, record in data["roots"]["tianji"]["files"].items():
        if name in pins["tianji"]:
            record.update(pins["tianji"][name])
    update(pot, data)
    paper = target / "dexhand-paper-half-fold-i00-privileged/instance.json"
    instance = json.loads(paper.read_text())
    instance["model_sha256"] = pins["paper"]
    update(paper, instance)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--arm64", action="store_true")
    options = parser.parse_args()
    materialize(options.source.resolve(), options.out)
    if options.arm64:
        arm64(options.out, options.source / "images/dexhand/assets")
