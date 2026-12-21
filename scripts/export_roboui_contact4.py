"""Export fixed Contact Harness practice scenes and reference motions from 5827438.

Use the unmodified contact4 directory on PYTHONPATH with the authors' pinned
robosuite and MuJoCo versions. No running controller or hardware is required.
"""
import argparse
import hashlib
from pathlib import Path
import os
import random
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import xml.etree.ElementTree as ET

import numpy as np
import mujoco
from scipy.spatial.transform import Rotation
import sim_task_server as server
from roboui_fixtures import OUT, dump
from roboui_assets import assemble

TASKS={
    'stack': ('red cube', 'Stack the red cube on the green one. Release and keep the stack stable for 10 seconds.',
              '把红色方块叠在绿色方块上，松开并稳定保持 10 秒。'),
    'place': ('bowl', 'Put the bowl on the plate. Center it within 6 cm and leave it there for 10 seconds.',
              '把碗放在盘子上，离盘心小于 6 厘米，松手后保持 10 秒。'),
    'pivot': ('box', 'Stand the box up against the wall. Leave it upright and untouched for 2 seconds.',
              '把盒子靠墙立起，移开机械手并让盒子保持静止 2 秒。'),
    'wipe': ('wiper', 'Wipe every mark off the table. Press the pad flat and sweep the whole trail.',
             '让擦头平贴桌面，擦净全部痕迹。'),
}


def run_one(key):
    random.seed(0)
    np.random.seed(0)
    return server.RobosuiteSim(SimpleNamespace(benchmark=key, seed=0), realtime=False)


def geometry(s):
    """Carry edits made after XML compilation, including friction and finger servos."""
    text = server._add_sh_cameras(s.inner.model.get_xml())
    original = mujoco.MjModel.from_xml_string(text)
    changes = {}
    attrs = ('body_pos', 'body_quat', 'body_mass', 'body_inertia', 'geom_pos', 'geom_rgba',
             'geom_size', 'geom_conaffinity', 'geom_condim', 'geom_friction', 'geom_solref',
             'cam_pos', 'cam_quat', 'actuator_gainprm', 'actuator_biasprm', 'actuator_forcerange',
             'site_rgba', 'dof_damping')
    for a in attrs:
        x, y = (getattr(model, a).ravel() for model in (original, s.m))
        if not np.array_equal(x,y):
            changes[a] = [[int(i),y[i]] for i in np.flatnonzero(x != y)]
    tree = ET.fromstring(text)
    for k in ('meshdir','texturedir','assetdir'):
        tree.find('compiler').attrib.pop(k,None)
    opt=tree.find('option')
    for name in ('impratio','timestep','noslip_iterations'):
        opt.set(name,str(getattr(s.m.opt,name)))
    flags=opt.find('flag')
    if flags is None:
        flags=ET.SubElement(opt,'flag')
    flags.set('nativeccd','disable')
    return ET.tostring(tree,encoding='unicode'), changes


def describe(key,s):
    t=s.inner
    m,d=s.m,s.d
    if key in ('stack','place'):
        a,b=(t.cubeA,t.cubeB) if key=='stack' else (t.bowl,t.plate)
        def geoms(g):
            return [m.geom(k).id for k in g.contact_geoms]
        pads=t.robots[0].gripper.important_geoms
        return dict(a=geoms(a),b=geoms(b),bodies={k.name:m.body(k.root_body).id for k in (a,b)},
                    pads=[[m.geom(x).id for x in pads[h+'_fingerpad']] for h in ('left','right')],
                    table=t.table_offset[2],hold=server.STABLE_HOLD_S)
    if key=='pivot':
        return dict(bodies=dict(box=t.box_body,wall=t.wall_body), robot=sorted(t.pv_robot_bodies),
                    table=t.table_offset[2], face=t.wall_face_x, size=t.box_size, dof=t.box_dof)
    markers=t.model.mujoco_arena.markers
    assert key=='wipe' and len(markers)==t.num_markers and not t.wiped_markers
    return dict(bodies={'tool':s.flange},markers=[[m.body(x.root_body).id,m.geom(x.visual_geoms[0]).id] for x in markers],
                arm=[m.geom(i).id for i in t.robots[0].robot_model.contact_geoms],
                corners=[m.geom(i).id for i in t.robots[0].gripper.important_geoms['corners']])


def config(key,s,changes):
    m,d=s.m,s.d
    assert all(np.array_equal(arr,np.arange(7)) for arr in (s.arm_act,s.arm_dof,s.arm_qpos))
    assert not s.success and s.dt==.002 and m.nu==(9 if s.has_fingers else 7)
    if s.has_fingers:
        assert s.finger_q==s.grip_acts==[7,8]
    meta=dict(id='contact4-'+key.replace('_','-'),native=s.task_info['benchmark'],suite='Contact Harness',
              family='contact4',source='NTUMARS/Contact-Harness',sourceVersion='5827438',seed=0,
              robot='Panda',rotation=True,hasGrip=bool(s.has_fingers),successMode='terminal')
    s.start('cartesian_impedance')
    state={k:getattr(d,k).ravel().copy() for k in ('qpos','qvel','act','ctrl','mocap_pos','mocap_quat','qacc_warmstart','qfrc_applied')}
    cfg=dict(**meta,kind=key,xml='world.xml',time=d.time,state=state,changes=changes,
             shape=[m.nbody,m.ngeom,m.njnt,m.nsite,m.nq,m.nv,m.nu,m.nmocap],
             steps=25*s.substeps,table=s.inner.table_offset[2],grip=s.grip_cmd,dt=s.dt,substeps=s.substeps,hand=m.body(s.flange).name,
             tcp=m.site(s.tcp).name,joints=[m.joint(j).name for j in range(7)],
             fingers=[m.body(m.jnt_bodyid[j]).name for j in [7,8]] if s.has_fingers else [],
             camera=m.camera(s.cam_map['head']).id,wrist=m.camera(s.cam_map['left_wrist']).id,
             target0=d.site_xpos[s.tcp].copy(),R0=d.site_xmat[s.tcp].ravel().copy(),
             K=np.r_[s.Kt,s.Kr],D=np.r_[s.Dt,s.Dr],task=describe(key,s))
    return meta,cfg


def control(s,relative):
    p=np.array(s.cart_ref,copy=True)
    mat=s.R_wb@Rotation.from_euler('xyz',p[3:]).as_matrix()
    p[:3]+=s.R_wb.T@np.array(relative[:3])
    m=Rotation.from_rotvec(relative[3:6]).as_matrix()@mat
    p[3:]=Rotation.from_matrix(s.R_wb.T@m).as_euler('xyz')
    s.grip_cmd=relative[6]
    n=relative[7]
    assert s.set_target(p, n*s.dt)
    for i in range(n):
        s.control_tick()
        if s.success:
            break
    return dict(action=relative,q=s.d.qpos.copy(),v=s.d.qvel.copy(),u=s.d.ctrl.copy(),
                p=s.d.site_xpos[s.tcp].copy(),hit=bool(s.success))


def snapshot(root,out):
    root.mkdir(exist_ok=True,parents=True)
    ids=[]
    for key,(obj,en,zh) in TASKS.items():
        s=run_one(key)
        try:
            xml,changes=geometry(s)
            meta,cfg=config(key,s,changes)
            uid=meta['id']
            ids.append(uid)
            data=dict(xml=xml,meta=meta,cfg=cfg,label=dict(object=obj,en=en,zh=zh))
            (root/(uid+'.json')).write_text(dump(data))
            g=s.grip_cmd
            moves=[[0.,0.,0.,0.,0.,0.,g,1],[0.,0.,0.,0.,0.,0.,g,24],
                   [.012,0.,.005,0.,0.,0.,g,50],[0.,-.011,0.,0.,0.,.06,g,50],
                   [-.012,.011,.005,0.,0.,-.06,g,75],[0.,0.,0.,0.,0.,0.,0.,100],
                   [0.,0.,0.,0.,0.,0.,g,200]]
            trace=[control(s,a) for a in moves]
            (root/(uid+'.motion.json')).write_text(dump(trace))
            print(key,cfg['shape'],cfg['dt'],cfg['substeps'],flush=True)
            fixtures(root,key,s,cfg)
        finally:
            s.env.close()
    assemble(root,out,"contact4",ids)


def fixtures(root,key,s,cfg):
    """Isolated goal checks, never used as browser resets or scored runs."""
    t,m,d=s.inner,s.m,s.d
    d.qpos[:]=cfg["state"]["qpos"]
    d.qvel[:]=0
    d.time=cfg['time']
    s.env.sim.forward()
    cases=[]
    if key in ('stack','place'):
        a,b=cfg['task']['bodies'].values()
        qi=m.jnt_qposadr[m.body_jntadr[a]]
        def sample():
            s.env.sim.forward()
            cases.append(dict(q=d.qpos.copy(),hit=bool(t._check_success())))
        sample()
        pos=d.xpos[b].copy()
        for dz in np.arange(.08,0.,-.0002):
            d.qpos[qi:qi+3]=pos+[0.,0.,dz]
            s.env.sim.forward()
            if t._check_success():
                d.qpos[qi+2]-=.00025
                sample()
                break
        assert cases[-1]['hit'], key
        d.qpos[qi]+=.12
        sample()
    if key=='pivot':
        t.peak_force=0.
        t.still_since=None
        def sample(seconds):
            d.qvel[:]=0
            s.env.sim.forward()
            target=d.qpos.copy()
            t.pivot_tick()
            d.time+=seconds
            t.pivot_tick()
            cases.append(dict(q=target,hit=bool(t._check_success()), seconds=seconds))
        sample(2.10)
        qi=t.box_qpos
        d.qpos[qi:qi+3]=[t.wall_face_x-t.box_size[2]/2-.007,0.,t.table_offset[2]+t.box_size[0]/2+.001]
        d.qpos[qi+3:qi+7]=Rotation.from_euler('y',90,degrees=True).as_quat()[[3,0,1,2]]
        t.still_since=None
        sample(1.98)
        t.still_since=None
        sample(2.2)
        d.qpos[qi]-=.04
        t.still_since=None
        sample(2.10)
        assert [v['hit'] for v in cases]==[False,False,True,False]
    if key=='wipe':
        cases=wipe_fixtures()
    assert any(v['hit'] for v in cases) and not cases[0]['hit']
    (root/(cfg['id']+'.predicate.json')).write_text(dump(cases))


def wipe_fixtures():
    s=run_one("wipe")
    try:
        s.start("cartesian_impedance")
        t=s.inner
        result=[]
        target=s.d.site_xpos[s.tcp].copy()

        def move(x,y,z):
            nonlocal target
            delta=np.array([x,y,z])-target
            n=max(1,int(np.ceil(np.linalg.norm(delta)/.038)))
            action=[*(delta/n),0.,0.,0.,0.,130]
            for _ in range(n):
                row=control(s,action)
                row["wiped"]=sorted(s.m.body(marker.root_body).id for marker in t.wiped_markers)
                result.append(row)
                if s.success:
                    break
            target=np.array([x,y,z])

        move(.02,-.13,.941)
        for z in (.893,.881):
            for i,x in enumerate((.02,.044,.071,.094,.12,.135,.04)):
                y=.19*(-1)**i
                move(x,-y,z)
                if s.success:
                    return result
                move(x,y,z)
                if s.success:
                    return result
        raise ValueError("Incomplete native cleaning trace")
    finally:
        s.env.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures',type=Path)
    parser.add_argument('--out',type=Path,default=OUT)
    a=parser.parse_args()
    with TemporaryDirectory() as temp:
        server.URDF_OUT=Path(temp)/'sim.urdf'
        snapshot(a.fixtures,a.out)
