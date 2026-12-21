"""Build seeded Fruit Gym scenes and independent native action traces.

Run separately from the site build in a clean Fruit Gym 397abec + MuJoCo
3.17.0 environment. Browser resets contain no actions or success labels.
Export with --multi, install the packs, then run
  node scripts/check_roboui_fruit.mjs OUT/fixtures --emit-actions
  python scripts/export_roboui_fruit.py OUT --paired --multi
  node scripts/check_roboui_fruit.mjs OUT/fixtures
Paired checks run browser-generated test actions through the real Gym API.
Flexible stems can diverge after contact. Preserve the original Python-only
positive tests separately for diagnosing differences in either direction.
"""
from pathlib import Path
import argparse
import json
import random
import subprocess
import xml.etree.ElementTree as ET
import numpy as np
import mujoco as mj
import gymnasium as gym
import fruit_gym
from scipy.spatial.transform import Rotation
from roboui_fixtures import dump
from roboui_assets import assemble

ROOT = Path(fruit_gym.__file__).resolve().parent
XML = ROOT / 'envs/xmls/mjmodel.xml'
REV = '397abec4122f6ee5f52a3801a4cefb07a8fd6642'
SINGLE = 'PickStrawbEnv-v1'
MULTI = 'PickMultiStrawbEnv-v1'
STATE = 'qpos qvel act ctrl mocap_pos mocap_quat qacc_warmstart qfrc_applied xfrc_applied'.split()
MUTABLE = ('body_pos body_quat geom_contype geom_conaffinity geom_group geom_size geom_pos geom_quat '
           'geom_rgba geom_matid body_gravcomp cam_pos cam_quat jnt_stiffness dof_damping dof_frictionloss '
           'jnt_range qpos0 springref body_mass body_inertia geom_friction geom_solref geom_solimp '
           'actuator_gainprm actuator_biasprm geom_margin geom_gap body_contype body_conaffinity '
           'light_pos light_dir light_diffuse light_specular light_ambient light_active mat_rgba cam_fovy').split()


def scene_xml(m):
    """Keep every geom and physics mesh. Omit only unreferenced meshes and background textures."""
    root = ET.parse(XML).getroot()
    root.find('option').set('timestep', str(m.opt.timestep))
    tree = root.find('asset')
    used = {m.mesh(i).name for i in m.geom_dataid if i >= 0}
    colors = {'floor':'.26 .35 .26 1', 'table_surface':'.75 .65 .5 1',
              'brick_wall':'.67 .65 .6 1', 'aluminium':'.65 .65 .66 1'}
    for el in list(tree):
        if el.tag == 'mesh':
            if el.get('name') not in used:
                tree.remove(el)
                continue
            el.set('file', str(XML.parent / 'assets' / el.get('file')))
        if el.tag == 'texture':
            if el.get('name') == 'strawb_leaves':
                el.set('file', str(XML.parent / el.get('file')))
            else:
                tree.remove(el)
        if el.tag == 'material' and el.get('texture') and el.get('texture') != 'strawb_leaves':
            el.attrib.pop('texture')
            el.set('rgba', colors.get(el.get('name'), '.6 .14 .1 1'))
    root.find('compiler').attrib.pop('meshdir', None)
    xml = ET.tostring(root, encoding='unicode')
    browser = mj.MjModel.from_xml_string(xml)
    changes = {}
    for key in MUTABLE:
        if not hasattr(m, key):
            continue
        native = getattr(m, key).ravel()
        b = getattr(browser, key).ravel()
        entries = np.flatnonzero(native != b)
        if entries.size:
            changes[key] = [(int(i), native[i]) for i in entries]
            b[entries] = native[entries]
    for key in ['timestep','integrator','cone','solver','gravity','iterations','disableflags','enableflags','impratio','viscosity']:
        np.testing.assert_array_equal(getattr(m.opt,key), getattr(browser.opt,key), err_msg=key)
    for i, g in enumerate(m.geom_dataid):
        if g>=0:
            assert browser.mesh(browser.geom_dataid[i]).name == m.mesh(g).name
    return xml, changes


def launch(env_id, seed):
    np.random.seed(seed)
    random.seed(seed)
    e = gym.make(env_id, cameras=[], width=320, height=320, render_mode='rgb_array',
                 image_obs=False, randomize_domain=(env_id == MULTI))
    u = e.unwrapped
    m, d = u.model, u.data
    # At the end of reset the upstream controller consumes derived quantities
    # from the last integration tick. Recreate that exact tick, not a forward()
    # at a different pose or an approximation of the reset.
    state = {}
    original = mj.mj_step
    def record(model, data, *args, **kw):
        if data is d:
            state.update(time=data.time, **{k:getattr(data,k).ravel().copy() for k in STATE})
        return original(model,data,*args,**kw)
    try:
        mj.mj_step = record
        e.reset(seed=seed)
    finally:
        mj.mj_step = original
    assert np.isclose(state['time'] + m.opt.timestep, d.time)
    return e,u,m,d,state


def snapshot(env_id, seed):
    e,u,m,d,initial = launch(env_id,seed)
    assert e.action_space.shape == (7,) and not u.gripper_pause and u.ee_dof == 6
    assert u.gripper_state == 0 and u.prev_grasp_time == 0
    assert all(np.array_equal(x,np.arange(7)) for x in (u._panda_dof_ids, u._panda_ctrl_ids))
    assert m.nu==8 and u._gripper_ctrl_id==7
    multi = env_id==MULTI
    xml,changes = scene_xml(m)
    meta = dict(id='fruit-cluster' if multi else 'fruit-stem',native=env_id,
                suite='Fruit Gym',family='fruit',source='emlynw/fruit-gym',
                sourceVersion=REV[:7],seed=seed,robot='Panda',rotation=True,hasGrip=True,
                runtime='runtime-3170', maxSteps=e.spec.max_episode_steps,successMode='first-hit')
    ripe = [int(i) for i in u.red_blocks] if multi else [1]
    origin = {str(i):u.red_positions[i].copy() if multi else u._block_init.copy() for i in ripe}
    cfg = dict(**meta,kind='multi' if multi else 'single',xml='world.xml',changes=changes,
               shape=[m.nbody,m.ngeom,m.njnt,m.nsite,m.nq,m.nv,m.nu,m.nmocap],
               time=initial.pop('time'),state=initial,home=u._PANDA_HOME,
               steps=int(.8*u._n_substeps),
               posScale=u.pos_scale,rotScale=u.rot_scale,xyzBounds=u._CARTESIAN_BOUNDS,
               rpyBounds=u._ROTATION_BOUNDS,q0=np.roll(u.initial_rotation.as_quat(),1),
               gripDelay=u.gripper_sleep,gripMax=u._GRIPPER_MAX,gripMin=u._GRIPPER_MIN,
               joints=[m.joint(j).name for j in range(7)],fingers=['left_finger','right_finger'],
               hand='hand',camera=m.camera('front').id,wrist=m.camera('wrist1').id,
               ripe=ripe,origin=origin,table=.55,
               gripThreshold=u.grasp_threshold if multi else .5,
               delay=u.disappear_delay_steps if multi else 0,
               remove={str(i): [g for g in range(m.ngeom) if m.body(m.geom_bodyid[g]).name
                                in {f'block{i}{size}' for size in ('','_small','_big')}] for i in ripe},
               geomNames=[m.geom(i).name for i in range(m.ngeom)])
    label=dict(object='ripe strawberry',en='Pick all ripe strawberries' if multi else 'Pinch the strawberry stem',
               zh='采摘所有成熟草莓' if multi else '夹住红草莓的果梗')
    return e,u,m,d,dict(xml=xml,meta=meta,cfg=cfg,label=label)


def sample(u,action=None,info=None):
    d=u.data
    return dict(action=action,time=d.time,q=d.qpos.copy(),dq=d.qvel.copy(),ctrl=d.ctrl.copy(),
                pose=d.mocap_pos[0].copy(),quat=d.mocap_quat[0].copy(),
                pinch=d.site('pinch').xpos.copy(),tip=d.site('long_pinch').xpos.copy(),
                target=d.sensor('block1_pos').data.copy(),grip=int(u.gripper_state),
                success=bool(info and info['success']),ripe=list(getattr(u,'red_blocks',[1])),picked=getattr(u,'_blocks_picked',0))


def moves(e,u,actions):
    trace = [sample(u)]
    for action in actions:
        a=np.array(action,dtype=np.float32)
        _,_,term,trunc,info=e.step(a)
        trace.append(sample(u,a,info))
        if term or trunc or info['success']:
            break
    return trace


def smoke():
    for i in range(46):
        yield [0.38*np.sin(.57*i),.46*np.cos(.21*i),-.54*np.sin(.32*i),
               -.29*np.sin(i*.8),.4*np.cos(.37*i),.23*np.sin(.23*i),
               1 if i<7 else -1 if i<29 else 1]


def expert(u):
    # Test only. Native feedback through the public 7D action, no state writes.
    d=u.data
    stage=0
    for _ in range(245):
        R=Rotation.from_quat(np.roll(d.sensor('pinch_quat').data,-1))
        target=d.geom('stem1').xpos+[-.002 if stage else -.07,0,.006]
        delta=target-d.site('long_pinch').xpos
        if stage==0 and np.linalg.norm(delta)<.006:
            stage=1
        elif stage==1 and np.linalg.norm(delta)<.00175:
            stage=2
        local=R.inv().apply(delta)
        rot=(u.initial_rotation*R.inv()).as_euler('xyz')
        yield np.clip(np.r_[local[::-1]/u.pos_scale,rot/u.rot_scale,float(stage==2)],-1,1)



def multi(u,config=(.005,-.002,.0025),limit=510):
    d=u.data
    st=0
    prior=None
    grip=0
    hold=0
    wait=0
    delta=1.
    for step in range(limit):
        R=Rotation.from_quat(np.roll(d.sensor("pinch_quat").data,-1))
        tcp=d.site("long_pinch").xpos.copy()
        if not u.red_blocks:
            yield np.zeros(7)
            break
        idx=min(u.red_blocks,key=lambda n:u.red_positions[n][0])
        orig=d.geom(f'stem{idx}').xpos.copy()
        if idx!=prior:
            hold=0
            st=0
            if prior:
                wait=16
                retr=tcp.copy()-[.083,0,0]
            prior=idx

        if wait:
            target=retr; wait-=1
        else:
            target=orig+[config[1] if st else -.061,0,.014 if idx==1 else config[0]]
            delta=np.linalg.norm(target-tcp)
            if st==0 and delta<.007:st=1
            elif st==1 and delta<(.00345 if idx==1 else config[2]):st=2
        if st==2:hold+=1
        local=R.inv().apply(target-tcp)
        rot=(u.initial_rotation*R.inv()).as_euler('xyz')
        grip=1. if st==2 else -1.
        yield np.clip(np.r_[local[::-1]/u.pos_scale,rot/u.rot_scale,grip],-1.,1.).astype(np.float32)
        if hold>40 and not u._pending_removals and prior in u.red_blocks:
            break


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('out',type=Path)
    ap.add_argument('--multi',action='store_true')
    ap.add_argument('--paired',action='store_true',help='Replay out-of-tree QA actions in native Fruit Gym.')
    args=ap.parse_args()
    assert mj.__version__=='3.17.0'
    assert subprocess.check_output(['git','-C',str(ROOT),'rev-parse','HEAD'],text=True).strip()==REV
    folder=args.out/'fixtures'
    folder.mkdir(parents=True,exist_ok=True)
    names=[]
    for env_id in ([SINGLE,MULTI] if args.multi else [SINGLE]):
        if args.paired:
            key='fruit-stem' if env_id==SINGLE else 'fruit-cluster'
            actions=json.loads((folder/(key+'.actions.json')).read_text())
            e,u,m,d,_=launch(env_id,0)
            try:
                assert 1 <= len(actions) <= e.spec.max_episode_steps
                for a in actions:
                    assert e.action_space.contains(np.asarray(a,dtype=np.float32))
                trace=moves(e,u,actions)
                assert len(trace)==len(actions)+1 and trace[-1]['success']
                assert not any(x['success'] for x in trace[:-1])
                (folder/(key+'.paired.json')).write_text(dump(trace))
                print('paired native',key,len(trace)-1,flush=True)
            finally:
                e.close()
            continue
        e,u,m,d,x=snapshot(env_id,0)
        key=x['meta']['id']
        print(key,x['cfg']['ripe'],x['cfg']['time'],list(x['cfg']['changes']),flush=True)
        names.append(key)
        (folder/(key+'.json')).write_text(dump(x))
        samples=moves(e,u,smoke())
        assert not any(v['success'] for v in samples)
        (folder/(key+'.negative.json')).write_text(dump(samples))
        e.close()
        del e,u,m,d
        if env_id in (SINGLE,MULTI):
            e,u,m,d,_=launch(env_id,0)
            samples=moves(e,u,expert(u) if env_id==SINGLE else multi(u))
            print('grip success',len(samples)-1,samples[-1]['success'],flush=True)
            assert samples[-1]['success'] and not any(v['success'] for v in samples[:-1])
            (folder/(key+'.positive.json')).write_text(dump(samples))
            e.close()
            del e,u,m,d
    if not args.paired:
        assemble(folder,args.out,'fruit',names)


if __name__=='__main__':
    main()
