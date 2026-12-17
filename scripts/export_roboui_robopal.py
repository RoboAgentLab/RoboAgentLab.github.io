"""Export RoboPal df5a503 CARTIK practice tasks and upstream rollouts.

Use a clean scratch checkout, Python 3.11, NumPy 1.26.4 and MuJoCo 3.1.6.
RoboPal writes its combined XML in its package's assets folder at startup.
"""
import argparse
import hashlib
import json
from pathlib import Path
import random
import xml.etree.ElementTree as ET

import numpy as np
import mujoco
import robopal
from roboui_fixtures import OUT, base_state, dump, pack, write_packages


SEED = 42
ROOT = Path(robopal.__file__).resolve().parent / "assets"
TASKS = {
    'pick': ('PickAndPlace-v1', 'Move the green block to the target, within 2 cm of its center.', '把绿色方块移到目标位置，距离小于 2 厘米。', 'green block',
             [('body', 'green_block', 'goal_site', .02, 'is_success')]),
    'stack': ('MultiCubeStack-v1', 'Stack the red, green and blue blocks at their matching targets. Each center must be within 2 cm.', '把红、绿、蓝方块叠放到对应目标，每个距离小于 2 厘米。', 'colored blocks',
              [('body', color+'_block', color+'_goal', .02, 'is_success') for color in ('red', 'green', 'blue')]),
    'drawer': ('Drawer-v1', 'Open the drawer to bring its handle within 2 cm of the target.', '拉开抽屉，直到把手距离目标小于 2 厘米。', 'drawer handle',
               [('site', 'drawer', 'drawer_goal', .02, 'is_success')]),
    'cabinet': ('LockedCabinet-v1', 'Unlock the cabinet and open its left door. Both target distances must be below 3 cm.', '解开柜门锁，打开左侧柜门。两个目标距离都要小于 3 厘米。', 'cabinet latch and left handle',
                [('site', 'beam_left', 'cabinet_mid', .03, 'is_unlock_success'),
                 ('site', 'left_handle', 'cabinet_left_opened', .03, 'is_door_success')]),
    'box': ('DrawerBox-v1', 'Open the drawer and place the green block at its target. Both target distances must be below 2 cm.', '拉开抽屉，把绿色方块放到目标处。两个目标距离都要小于 2 厘米。', 'drawer and green block',
            [('site', 'drawer', 'drawer_goal', .02, 'is_drawer_success'),
             ('body', 'green_block', 'cube_goal', .02, 'is_place_success')]),
}


def files_for(env, shared):
    src = ROOT / "robot.xml"
    tree = ET.parse(src)
    for elem in tree.iter():
        if 'file' in elem.attrib:
            asset = (src.parent / elem.get('file')).resolve()
            asset.relative_to(ROOT)
            data = asset.read_bytes()
            name = 'assets/' + hashlib.sha256(data).hexdigest()[:24] + asset.suffix
            if 'name' not in elem.attrib and elem.tag in ('mesh','texture','hfield'):
                elem.set('name',asset.stem)
            elem.set('file',name)
            assert shared.setdefault(name, data) == data
    xml = ET.tostring(tree.getroot(), encoding='utf8')
    assert str(ROOT).encode() not in xml
    return xml


def config(env, key, label):
    name, en, zh, obj, goals = label
    r, c, m, d = env.robot, env.controller, env.mj_model, env.mj_data
    a, = env.agents
    assert c.reference == 'base' and not c.is_pd and c.interpolator is None
    assert env.action_type == 'velocity' and np.allclose(r.get_base_xmat(a),np.eye(3))
    assert list(r.arm_joint_indexes[a]) == list(range(7))
    assert np.allclose(m.jnt_dofadr[:7], np.arange(7))
    assert np.allclose(m.jnt_qposadr[:7], np.arange(7))
    assert np.allclose(m.actuator_trnid[:7, 0], np.arange(7))
    assert np.array_equal(c.K, np.full(7,80)) and np.array_equal(c.B, np.full(7,20))
    assert env.action_scale == .1 and env._n_substeps == 50
    assert type(r.end[a]).__name__ in ('PandaHand', 'RethinkGripper')
    meta = dict(id='robopal-'+key, family='robopal', native=name, suite='RoboPal',
                source='NoneJou072/robopal', sourceVersion='df5a503', seed=SEED,
                robot='Panda' if m.nu==8 else 'Diana', hasGrip=True,
                maxSteps=env.max_episode_steps, successMode='final')
    if len(set(g[-1] for g in goals)) > 1:
        meta['successMode']='all-flags'
    cfg=base_state(m,d)
    cfg.update(meta, xml='robot.xml', kind=key, goals=goals, steps=env._n_substeps,
               end=r.end_name[a], hand=r.end_name[a], joints=[m.joint(i).name for i in range(7)], tcp='0_grip_site', base=r.get_base_xpos(a), quat=r.init_quat[a],
               pos=env.desired_position.copy(), lo=r.pos_min_bound, hi=r.pos_max_bound,
               bounds=r.mani_joint_bounds[a], grip=[env.grip_min_bound,env.grip_max_bound],
               fingers=[m.body(i).name for i in range(m.nbody) if 'finger' in m.body(i).name])
    pristine = mujoco.MjModel.from_xml_path(str(ROOT / 'robot.xml'))
    for field in ('site_pos','body_pos','geom_pos','site_rgba','body_quat','geom_quat','geom_rgba'):
        current=getattr(m,field).ravel()
        changed=np.flatnonzero(current!=getattr(pristine,field).ravel())
        if len(changed):
            cfg['changes'][field]=[[int(i),float(current[i])] for i in changed]
    return meta, cfg, dict(en=en,zh=zh,object=obj)


def samples(env, cfg):
    d=env.mj_data
    rng=np.random.default_rng(881)
    def frame():
        points=[[(env.get_site_pos if ref=='site' else env.get_body_pos)(src).copy(),env.get_site_pos(dst).copy()] for ref,src,dst,_,_ in cfg['goals']]
        tests=env._get_info()
        flags={k:bool(v) for k,v in tests.items()}
        for k,v in flags.items():
            assert v==all(np.linalg.norm(x-y)<g[3] for g,(x,y) in zip(cfg['goals'],points) if g[4]==k)
        return dict(q=d.qpos.copy(), v=d.qvel.copy(), ctrl=d.ctrl.copy(),tcp=env.get_site_pos(cfg['tcp']).copy(),
                    points=points, flags=flags, success=all(flags.values()), time=d.time)
    initial=frame()
    assert not initial['success']
    steps=[]
    for i in range(min(cfg['maxSteps'],64)):
        ctrl=rng.uniform(-.1,.1,4)
        if i<5:
            ctrl[:3]=[0,0,0] if i==0 else [.05,.04*(-1)**i,-.02]
        ctrl[-1]=1 if i<16 else -1 if i<32 else 0
        _,_,terminated,truncated,info=env.step(ctrl.copy())
        s=frame()
        assert not terminated and s['flags']=={k:bool(v) for k,v in info.items()}
        s.update(action=ctrl, truncated=bool(truncated))
        steps.append(s)
    edge=[]
    for offset in (0., .019999, .02, .020001, .029999, .03, .030001):
        a, b = np.array([offset, 0., 0.]), np.zeros(3)
        edge.append(dict(delta=offset, expected=[bool(env._is_success(a,b,th=g[3])) for g in cfg['goals']]))
    return dict(initial=initial,steps=steps,edge=edge)


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--traces',type=Path,required=True)
    ap.add_argument('--out',type=Path,default=OUT)
    args=ap.parse_args()
    args.traces.mkdir(exist_ok=True,parents=True)
    shared, packets, tasks, goals = {}, {}, [], {}
    for key, task in TASKS.items():
        np.random.seed(SEED)
        random.seed(SEED)
        env=robopal.make(task[0],render_mode=None)
        env.reset(seed=SEED)
        meta,cfg,label=config(env,key,task)
        item=meta['id']
        packets[item]=pack({'reset.json':dump(cfg).encode(),cfg['xml']:files_for(env,shared)})
        tasks.append(meta)
        goals[item]=label
        (args.traces/(item+'.json')).write_text(dump(samples(env,cfg)))
    packets['robopal']=pack(shared)
    write_packages(args.out/'packs',{'robopal'},tasks,packets)
    path=args.out/'goals.json'
    old=json.loads(path.read_text()) if path.exists() else {}
    path.write_text(json.dumps({**old,**goals},ensure_ascii=False,indent=2)+'\n')


if __name__=='__main__':
    main()
