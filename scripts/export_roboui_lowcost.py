"""Export the four gym-lowcostrobot environments with native success signals.

Use gym-lowcostrobot a1a2286, gymnasium 1.4, numpy 2.4.6, mujoco 3.17.0.
The default point-to-point controller uses action_mode='ee'.
"""
import argparse
import json
from pathlib import Path
import xml.etree.ElementTree as ET

import gymnasium as gym
import mujoco
import numpy as np
from gym_lowcostrobot import ASSETS_PATH

from roboui_fixtures import OUT, base_state, dump, pack, write_packages

BASE = Path(ASSETS_PATH)
SEED = 42
TASKS = {
    'reach': ('ReachCube-v0', 'reach_cube', 'Bring the end effector within 5 cm of the red cube.', '让末端接近红色方块，距离小于 5 厘米。'),
    'push': ('PushCube-v0', 'push_cube', 'Push the red cube within 5 cm of the blue target.', '把红色方块推到距蓝色目标 5 厘米以内。'),
    'pick': ('PickPlaceCube-v0', 'pick_place_cube', 'Lift the red cube within 5 cm of the elevated blue target.', '把红色方块举到空中的蓝色目标附近，距离小于 5 厘米。'),
    'stack': ('StackTwoCubes-v0', 'stack_two_cubes', 'Move the blue cube onto the red cube. The target is 3 cm above its center.', '把蓝色方块放到红色方块上，目标在红色方块中心上方 3 厘米。'),
}


def snapshot(kind, env):
    name, xml, en, zh = TASKS[kind]
    key = 'lowcost-' + kind
    u = env.unwrapped
    m, d = u.model, u.data
    grip = kind in ('pick', 'stack')
    assert env.action_space.shape == (3+int(grip),) and env.action_space.dtype == np.float32
    assert u.control_decimation == 20 and m.opt.timestep == .002
    assert u.distance_threshold == .05 and u.action_mode == 'ee'
    assert m.nu == 6 and m.nq == (20 if kind == 'stack' else 13)
    assert np.array_equal(m.jnt_qposadr[:7], np.arange(7))
    assert np.array_equal(m.jnt_dofadr[:7], np.arange(7))
    assert env.spec.max_episode_steps == 50
    meta = dict(id=key, native=name, family='lowcost', suite='Gym Low Cost Robot',
                source='perezjln/gym-lowcostrobot', sourceVersion='a1a2286', seed=SEED, hasGrip=grip,
                robot='Low Cost Robot', runtime='runtime-3170', maxSteps=50, successMode='terminal')
    cfg = base_state(m, d)
    cfg.update(meta, xml=xml+'.xml', kind=kind, dt=m.opt.timestep, steps=u.control_decimation,
               table=0, tolerance=u.distance_threshold, target=getattr(u, 'target_pos', None),
               hand='link_5', tcp='end_effector_site', fingers=['link_5', 'link_6'],
               joints=[m.joint(i).name for i in range(5)])
    if cfg['target'] is not None:
        idx = m.geom('target_region').id
        assert np.allclose(m.geom_pos[idx], cfg['target'])
        cfg['changes']['geom_pos'] = [[int(3*idx+j), v] for j,v in enumerate(cfg['target'])]
    label = dict(en=en, zh=zh, object='blue cube' if kind=='stack' else 'red cube')
    return meta, cfg, label


def pair(u, kind):
    if kind == 'stack':
        return u.data.body('cube_blue').xpos.copy(), u.data.body('cube_red').xpos.copy()+[0,0,.03]
    block = u.data.body('cube').xpos.copy()
    if kind == 'reach':
        return u.data.site('end_effector_site').xpos.copy(), block
    return block, u.target_pos.copy()


def trace(env, kind):
    u, frames = env.unwrapped, []
    d = u.data
    rng = np.random.default_rng(1003)
    for i in range(50):
        action = rng.uniform(-.7, .7, env.action_space.shape).astype(np.float32)
        if i < 4:
            action[:] = 0
            action[0] = (0, .16, .32, -.31)[i]
        if action.size == 4:
            action[-1] = -1 if i<12 else 1 if i<24 else -.4
        _, reward, done, truncated, info = env.step(action)
        a,b = pair(u, kind)
        assert bool(info['is_success']) == bool(done) == bool(u.is_success(a,b))
        frames.append(dict(q=d.qpos.copy(), ctrl=d.ctrl.copy(), action=action, time=d.time,
                           tcp=d.site('end_effector_site').xpos.copy(), a=a, b=b,
                           ok=bool(done), reward=reward, truncated=bool(truncated)))
        if done or truncated:
            break
    # Offline boundary tests query the same public is_success() function.
    cases = []
    for gap in (0, .049999, .05, .050001, .1):
        a,b = np.array([0,0,gap]),np.zeros(3)
        cases.append(dict(a=a,b=b,ok=bool(u.is_success(a,b))))
    return dict(frames=frames, cases=cases)


def main():
    assert mujoco.__version__ == "3.17.0"
    ap = argparse.ArgumentParser()
    ap.add_argument('--traces', type=Path, required=True)
    ap.add_argument('--out', type=Path, default=OUT)
    args = ap.parse_args()
    args.traces.mkdir(parents=True, exist_ok=True)
    shared = {'follower.xml':(BASE/'follower.xml').read_bytes()}
    for item in ET.fromstring(shared['follower.xml']).iter('mesh'):
        if 'file' in item.attrib:
            path = (BASE/'follower_meshes'/item.get('file')).resolve()
            shared[path.relative_to(BASE).as_posix()] = path.read_bytes()
    bundles = {'lowcost':pack(shared)}
    tasks, goals = [], {}
    for kind, (name,*_) in TASKS.items():
        env = gym.make(name, observation_mode='state', action_mode='ee')
        try:
            env.reset(seed=SEED)
            meta, cfg, label = snapshot(kind, env)
            key = meta['id']
            xml = cfg['xml']
            bundles[key] = pack({xml:(BASE/xml).read_bytes(), 'reset.json':dump(cfg).encode()})
            tasks.append(meta)
            goals[key] = label
            (args.traces/(key+'.json')).write_text(dump(trace(env, kind)))
        finally:
            env.close()
    write_packages(args.out/'packs', {'lowcost'}, tasks, bundles)
    g = args.out/'goals.json'
    existing = json.loads(g.read_text()) if g.exists() else {}
    g.write_text(json.dumps({**existing,**goals}, ensure_ascii=False, indent=2)+'\n')


if __name__=='__main__':
    main()
