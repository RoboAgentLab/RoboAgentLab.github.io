"""Rebuild each runtime in its own interpreter so identically named modules cannot leak."""
import argparse, subprocess, sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('runtime',type=Path)
p.add_argument('output',type=Path)
p.add_argument('--jobs',type=int,default=2)
p.add_argument('--resume',action='store_true')
p.add_argument('--filter',default='')
a=p.parse_args()
a.output.mkdir(exist_ok=True,parents=True)
def run(job):
    folder,hand=job
    key=folder.name[8:-15].replace('-','_')+'-'+hand
    if a.filter and a.filter not in key:return True
    if a.resume and (a.output/key/'meshes.json.gz').exists():return True
    log=a.output/(key+'.log')
    with log.open("w") as f:
        r=subprocess.call([sys.executable,'-B',str(Path(__file__).with_name('pack.py')),
           str(folder),hand,str(a.output)],stdout=f,stderr=subprocess.STDOUT)
    print(key,'FAIL' if r else 'OK',flush=True)
    return not r
jobs=[(folder,hand) for folder in sorted(a.runtime.glob('dexhand-*-i00-privileged'),
      key=lambda p:('essential-' not in p.name,p.name)) for hand in ('sharpa','wuji')]
assert len(jobs)==60
with ThreadPoolExecutor(max_workers=a.jobs) as pool:
    good=list(pool.map(run,jobs))
if not all(good):sys.exit(1)
