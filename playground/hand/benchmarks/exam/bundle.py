"""Content-addressed, reset-only DexHandExam distribution. No solution data."""
import argparse
from collections import defaultdict
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import fastcdc
import mujoco as mj

PIN = '258a77cb323f930890cb553e6356f80cb6e6250b'
HERE = Path(__file__).resolve().parent
WEB = HERE.parents[3] / 'web/blog/roboui/hand'
MEDIA = WEB / 'media/benchmarks/exam'
CLIENT = WEB / 'benchmarks/exam'
PRIVATE = re.compile(rb'/Users/|/home/[^ /]+/|/private/var/|/Volumes/|/mnt/workspace/|/var/folders/|\.npz\x00')

def digest(data):
    return hashlib.sha256(data).hexdigest()

def json_bytes(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()

def write(path, data):
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)

def clear_paths(model, raw):
    """MJB contains optional authoring paths. Preserve offsets, not host names."""
    paths = model.paths
    if not paths:
        return raw
    def local(p):
        return p.split(b'/')[-1].ljust(len(p), b'\0') if p.startswith(b'/') else p
    if paths.count(b'/') and raw.count(paths) != 1:
        raise ValueError('Ambiguous MJB path segment')
    cleaned = b'\0'.join(local(x) for x in paths.split(b'\0'))
    if cleaned != paths:
        raw = raw.replace(paths, cleaned)
    if PRIVATE.search(raw):
        raise ValueError('Unexpected host path in MJB')
    return raw

class Library:
    def __init__(self, kind):
        self.kind = kind
        self.data = {}
        self.users = defaultdict(set)

    def add(self, key, tag, data):
        if self.data.setdefault(tag, data) != data:
            raise ValueError('Collision in asset id '+tag)
        self.users[tag].add(key)

    def groups(self):
        members = defaultdict(list)
        for tag, users in self.users.items():
            members[tuple(sorted(users))].append(tag)
        # Keep small fragments with their local scene. The largest common
        # groups (each hand, the Tianji rig, etc.) are shared across tasks.
        result = defaultdict(list)
        for owners, tags in members.items():
            n = sum(len(self.data[t]) for t in tags)
            if n < 50000 and len(owners) > 1 and n * len(owners) < 450000:
                for key in owners:
                    result[(key,)].extend(tags)
            else:
                result[owners].extend(tags)
        return result

    def store(self, output):
        ref = defaultdict(dict)
        for owners, tags in self.groups().items():
            table = {}
            buf = io.BytesIO()
            for tag in tags:
                data = self.data[tag]
                table[tag] = (buf.tell(), len(data))
                buf.write(data)
            bin_data = buf.getvalue()
            if self.kind == 'mesh':
                bin_data = b'{' + b','.join(json_bytes(t) + b':' + self.data[t] for t in tags) + b'}'
            file = output(self.kind, bin_data)
            for owner in owners:
                for tag in tags:
                    if owner in self.users[tag]:
                        ref[owner][tag] = (file, *table[tag])
        return ref

def build(packs, output, client):
    assert mj.__version__ == '3.4.0'
    output.mkdir(parents=True, exist_ok=True)
    client.mkdir(parents=True, exist_ok=True)
    keys = sorted(p.name for p in packs.iterdir() if p.is_dir() and (p/'config.json').exists())
    if len(keys) != 60:
        raise ValueError('Expected 30 task pairs')
    used = {}
    def emit(kind, data):
        if kind not in ('mesh','physics') and PRIVATE.search(data):
            raise ValueError('Unexpected local path in '+kind)
        sha = digest(data)
        name = kind+'-'+sha[:20]+'.gz'
        if name not in used:
            packed = gzip.compress(data, compresslevel=7, mtime=0)
            write(output/name, packed)
            used[name] = [sha, len(data), len(packed)]
        return name

    phys = Library('physics')
    meshes = Library('mesh')
    chunks, meta = {}, {}
    chunk_hash = {}
    for key in keys:
        folder = packs / key
        cfg = json.loads((folder/'config.json').read_text())
        assert cfg['revision'] == PIN and cfg['id'] == key and key == cfg['task']+'-'+cfg['hand']
        model = mj.MjModel.from_binary_path(str(folder/'model.mjb'))
        raw = clear_paths(model, (folder/'model.mjb').read_bytes())
        chunk_hash[key] = digest(raw)
        layout = []
        for block in fastcdc.fastcdc(raw, min_size=4096, avg_size=16384, max_size=65536):
            piece = raw[block.offset:block.offset+block.length]
            tag = digest(piece)
            phys.add(key, tag, piece)
            layout.append(tag)
        chunks[key] = layout
        if model.nflex:
            assert model.nflex == 1 and model.flex_dim[0] == 2
            cfg['paper'] = {'faces': model.flex_elem.tolist(), 'color': model.flex_rgba[0].tolist()}
        with gzip.open(folder/'meshes.json.gz','rb') as h:
            for tag, data in json.load(h).items():
                meshes.add(key, tag, json_bytes(data))
        meta[key] = cfg
    pmap = phys.store(emit)
    mmap = meshes.store(emit)
    catalog = {}
    art = {}
    for key in keys:
        folder = packs / key
        cfg = meta[key]
        files = sorted({f for f,_,_ in pmap[key].values()})
        models = [[files.index(pmap[key][tag][0]), *pmap[key][tag][1:]] for tag in chunks[key]]
        visuals = sorted({f for f,_,_ in mmap[key].values()})
        geometry = json.loads((folder/'scene.json').read_text())
        for file in {g['texture'] for g in geometry if 'texture' in g}:
            pixels = (folder/'art'/file).read_bytes()
            assert file == digest(pixels)[:20]+'.png'
            (output/'art').mkdir(exist_ok=True)
            write(output/'art'/file,pixels)
            art[file] = digest(pixels)
        assert all(g['type'] != 7 or g['mesh'] in mmap[key] for g in geometry)
        checkpoint = json.loads((folder/'session.json').read_text())
        if any(re.search(r'solve|solution|replay|trajectory|demo|teacher', x) for x in checkpoint['files']):
            raise ValueError('Unexpected demonstration in '+key)
        packet = {'config':cfg, 'scene':geometry, 'checkpoint':checkpoint,
                  'chunks':models,'sha256':chunk_hash[key]}
        ref = emit('initial', json_bytes(packet))
        catalog[key] = {'id':key,'title':cfg['title'],'task':cfg['task'],'hand':cfg['hand'],
                        'nu':cfg['components'],'fixed':cfg['locked'],
                        'model':files,'render':visuals,'reset':ref}

    binding = emit('binding', (HERE/'interface.py').read_bytes())
    kernel = 'mj.wasm.gz'
    payload = (output/kernel).read_bytes()
    wasm = gzip.decompress(payload)
    used[kernel] = [digest(wasm), len(wasm), len(payload)]
    index = dict(source=PIN, art=art, kernel=kernel, binding=binding, assets=used, entries=catalog)
    write(client/'catalog.json',json_bytes(index) + b'\n')
    for p in output.glob('*.gz'):
        if p.name not in used and re.fullmatch(r'(mesh|physics|initial|binding)-[a-f0-9]{20}\.gz', p.name):
            p.unlink()
    print(len(catalog), 'scenes', len(used), 'files', round(sum(v[2] for v in used.values())/1e6,2), 'MB')

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('packs', type=Path)
    ap.add_argument('--assets', type=Path, default=MEDIA)
    ap.add_argument('--client', type=Path, default=CLIENT)
    args = ap.parse_args()
    build(args.packs, args.assets, args.client)
