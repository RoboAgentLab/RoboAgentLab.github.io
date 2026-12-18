"""Copy pinned CPython and WASM dependencies and their notices, without npm at runtime."""
import argparse
import hashlib
import json
import shutil
from pathlib import Path
from zipfile import ZipFile
import urllib.request
import subprocess

from bundle import MEDIA, PIN

parser = argparse.ArgumentParser()
parser.add_argument('efe', type=Path, help='EFE checkout with prepared images/dexhand/assets')
parser.add_argument('pyodide', type=Path, help='node_modules/pyodide 0.29.3')
parser.add_argument('--notices', type=Path, help='Offline license cache')
args = parser.parse_args()
packages = args.pyodide
assert json.loads((packages/'package.json').read_text())['version'] == '0.29.3'
assets = args.efe/'images/dexhand/assets'
dest = MEDIA/'py'
dest.mkdir(exist_ok=True, parents=True)
pin = json.loads((packages/'pyodide-lock.json').read_text())['packages']['numpy']
assert pin['version'] == '2.2.5' and pin['sha256'] == '6eaab6a7bb658d71ebe702911a3deab715323642462eb41b65565ca6a7cc23f1'
wheel = packages/pin['file_name']
if not wheel.is_file():
    urllib.request.urlretrieve('https://cdn.jsdelivr.net/pyodide/v0.29.3/full/'+wheel.name, wheel)
assert hashlib.sha256(wheel.read_bytes()).hexdigest() == pin['sha256']
hashes = {}
for name in ('pyodide.mjs','pyodide.asm.js','pyodide.asm.wasm','pyodide-lock.json','python_stdlib.zip',wheel.name):
    shutil.copyfile(packages/name,dest/name)
    hashes[name] = hashlib.sha256((dest/name).read_bytes()).hexdigest()
(dest/'hashes.json').write_text(json.dumps(hashes, indent=2, sort_keys=True)+'\n')

def get(stem,url):
    path = args.notices and args.notices/stem
    if path and path.is_file():
        return path.read_text()
    return urllib.request.urlopen(url, timeout=30).read().decode()

notices = [
    ('Embodied First Exam • DexHand', subprocess.check_output(['git','-C',str(args.efe),'show',PIN+':LICENSE'],text=True)),
    ('Sharpa Wave and Tianji (DexForce) • Apache-2.0', (assets/'hand/LICENSE').read_text()),
    ('Wuji Hand', (assets/'wuji_v2_2/LICENSE').read_text()),
    ('Tianji Marvin assembly and provenance', (assets/'tianji/NOTICE.md').read_text()),
    ('Tianji • Genesis', (assets/'tianji/LICENSE-GENESIS-MIT.txt').read_text()),
    ('DejaVu font included in the printed artwork', (args.efe/'embodied_first_exam/benchmarks/dexhand/privileged/environment/assets/DEJAVU_FONT_LICENSE.txt').read_text()),
    ('Book artwork', (args.efe/'embodied_first_exam/benchmarks/dexhand/privileged/environment/assets/ORIGINAL_CONTENT_LICENSE.txt').read_text()),
    ('Pyodide', get('PYODIDE','https://raw.githubusercontent.com/pyodide/pyodide/0.29.3/LICENSE')),
    ('CPython', get('PYTHON','https://raw.githubusercontent.com/python/cpython/v3.13.2/LICENSE'))]
with ZipFile(wheel) as z:
    for item in z.namelist():
        if 'LICENSE' in item:
            notices.append(('NumPy • '+item, z.read(item).decode()))
credits = """RoboUI • DexHandExam browser edition

Public source of the tasks, controllers and checkers
https://github.com/mll-lab-nu/embodied-first-exam/tree/258a77cb323f930890cb553e6356f80cb6e6250b/tasks/dexhand
Browser edition of the i00 scenes. The native Session.step and task checker
evaluate the submitted actuator targets locally. No solution paths are shipped.
The simulation loads a compiled reset scene. Authoring-only imports and paths
have been adapted. Visual meshes are reduced and rendered by Three.js.
Tianji was rebuilt from source. Asset hashes for that build and for the
folding task were verified against local files on macOS arm64. Numeric
results can diverge across architectures, especially in long contact episodes.
This interface and its results are independent of the official leaderboard.

The Dex RUA control layout was inspired by SkyDive-RUA-DexJoCo.
https://github.com/Liang-ZX/SkyDive-RUA-DexJoCo
The control panels, 3D presentation and inverse kinematics here are independent implementations.
Rubber Boots by L, powered by Poly Haven (CC0), https://polyhaven.com/a/rubber_boots
Claude Monet, Water Lilies (1906), Art Institute of Chicago 1933.1157 (public domain).
Original book artwork provided by the benchmark under CC0-1.0.

Sharpa Wave and Wuji Hand
https://github.com/google-deepmind/mujoco_menagerie/tree/0059d4335f8156206f63a35662313385f7ad6d74/sharpa_wave
https://github.com/wuji-technology/wuji-description/tree/829c9aa27cb12c3a49d5b8d63c9869dd8f656702
MuJoCo 3.4.0 (Apache-2.0)
https://github.com/google-deepmind/mujoco/tree/e55fff5dea6f1d5dd7963ca52eecc41d05ad0922
Third-party engine and Three.js notices are included in ../../../credits.txt.

Source code for the unmodified Pyodide runtime and its Python packages
https://github.com/pyodide/pyodide/tree/0.29.3
https://www.npmjs.com/package/pyodide/v/0.29.3
https://github.com/python/cpython/tree/v3.13.2
https://github.com/numpy/numpy/tree/v2.2.5
"""
for title, text in notices:
    credits += '\n\n'+title+'\n'+'-'*len(title)+'\n'+text.strip()+'\n'
assert '/Users/' not in credits
(MEDIA/'credits.txt').write_text('\n'.join(line.rstrip() for line in credits.splitlines())+'\n')
