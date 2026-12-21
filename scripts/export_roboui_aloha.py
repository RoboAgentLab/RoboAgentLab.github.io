"""Export fixed-reset scenes and independent action receipts from aloha_sim.

Use a clean google-deepmind/aloha_sim checkout at bacf7cb, dm-control
1.0.50 and MuJoCo 3.17.0. No cameras or task logic are changed upstream.
Render the same triangle and collision meshes in the browser. Display
textures are downsampled by the asset packer. QA traces stay out of packs.
"""
import argparse
import hashlib
from pathlib import Path
import json
import subprocess
import xml.etree.ElementTree as ET
import numpy as np
import mujoco as mj
from dm_control import mjcf
from aloha_sim import task_suite
from aloha_sim.tasks.base import aloha2_task as base
from aloha_sim.tasks import drawer_open, laptop_close
from aloha_sim.utils import success_detector_utils as success
from roboui_fixtures import dump
from roboui_assets import assemble

REV='bacf7cb6af81f7666e65c85f5710fe5b4340ee2c'
SOURCE=Path(task_suite.__file__).resolve().parents[1]
NAMES={
    'DrawerOpen':('aloha-drawer','bottom drawer','打开首饰盒的最下层抽屉'),
    'LaptopClose':('aloha-laptop','laptop screen','合上笔记本电脑'),
}
STATE='qpos qvel act ctrl qacc_warmstart qfrc_applied xfrc_applied mocap_pos mocap_quat userdata'.split()
FIELDS=('body_pos body_quat geom_pos geom_quat geom_group geom_contype geom_conaffinity '
        'geom_friction geom_size geom_rgba geom_matid body_mass body_inertia geom_solref geom_solimp '
        'jnt_range qpos0 jnt_stiffness dof_damping dof_frictionloss cam_pos cam_quat cam_fovy '
        'actuator_gainprm actuator_biasprm actuator_ctrlrange mat_rgba site_pos site_quat').split()


def scene(e,m,path):
    assets=path/'assets'
    assets.mkdir(exist_ok=True,parents=True)
    root=e.root_entity.mjcf_model
    xml=ET.fromstring(root.to_xml_string(precision=17))
    if xml.find('size') is None:
        ET.SubElement(xml,'size')
    # A skybox is display-only and unused by the WebGL camera.
    asset=xml.find('asset')
    for texture in asset.findall('texture'):
        if texture.get('type')=='skybox':
            asset.remove(texture)
    raw=root.get_assets()
    for el in xml.iter():
        if 'file' not in el.attrib:
            continue
        key=el.get('file')
        data=raw[key]
        p=assets/(hashlib.sha256(data).hexdigest()+Path(key).suffix.lower())
        if not p.exists():
            p.write_bytes(data)
        el.set('file',str(p.resolve()))
    s=ET.tostring(xml,encoding='unicode')
    shadow=mj.MjModel.from_xml_string(s)
    changes={}
    for name in FIELDS:
        a=getattr(m,name).ravel()
        b=getattr(shadow,name).ravel()
        assert a.shape==b.shape
        ix=np.flatnonzero(a!=b)
        if ix.size:
            changes[name]=[(int(i),a[i]) for i in ix]
    for k in ['timestep','integrator','cone','solver','gravity','iterations','disableflags','enableflags','impratio']:
        assert np.array_equal(getattr(m.opt,k),getattr(shadow.opt,k)),k
    return s,changes


def make(name,seed):
    a=task_suite.create_task_env(name,time_limit=80.,random_state=seed,cameras=())
    a.reset()
    m=a.physics.model.ptr
    d=a.physics.data.ptr
    spec=a.action_spec()
    assert spec.shape==(14,) and a.task._terminate_episode and a.physics.legacy_step
    assert list(m.actuator_trnid[:,0])==[*range(7),*range(8,15)]
    hold=d.ctrl.astype(np.float32)
    hold[[6,13]]=base.AlohaTask.convert_gripper(hold[[6,13]],'sim_ctrl','follower')
    return a,a.task,m,d,spec,hold


def root_velocity_idx(p,physics):
    j=mjcf.get_frame_freejoint(p.mjcf_model)
    assert j is not None
    return int(physics.model.jnt_dofadr[physics.bind(j).element_id])


def rule(e,p,name):
    if name in ('DrawerOpen','LaptopClose'):
        if name=='DrawerOpen':
            prop=e._object_prop
            joint,threshold='joint_bottom_drawer_low',drawer_open.OPEN_THRESHOLD
        else:
            prop=e._laptop_prop
            joint,threshold='screen_hinge',laptop_close._LAPTOP_CLOSED_JOINT_POS
        j=p.bind(prop.mjcf_model.find('joint',joint))
        return dict(kind='joint',threshold=threshold,pos=int(p.model.jnt_qposadr[j.element_id]),
                    body=int(p.model.jnt_bodyid[j.element_id]),v=[root_velocity_idx(prop,p)],
                    tol=success._QVEL_TOL)
    raise ValueError(name)


def snapshot(a,e,m,d,spec,hold,name,seed,path):
    xml,changes=scene(e,m,path)
    key,obj,zh=NAMES[name]
    meta=dict(id=key,native=name,suite='ALOHA Sim',family='aloha',source='google-deepmind/aloha_sim',
              sourceVersion=REV[:7],seed=seed,robot='ALOHA 2',rotation=True,hasGrip=True,
              runtime='runtime-3170',maxSteps=round(80/e.control_timestep),successMode='first-hit',arms=2)
    hands=['left','right']
    cfg=dict(**meta,xml='world.xml',changes=changes,time=d.time,
             shape=[m.nbody,m.ngeom,m.njnt,m.nsite,m.nq,m.nv,m.nu,m.nmocap],
             state={k:getattr(d,k).ravel().copy() for k in STATE if getattr(d,k).size},
             steps=round(e.control_timestep/m.opt.timestep),lo=spec.minimum,hi=spec.maximum,
             home=hold,table=0,camera=m.camera('teleoperator_pov').id,
             wrists=[m.camera('wrist_cam_'+side).id for side in hands],
             tips=[m.site(side+'\\gripper').id for side in hands],
             fingers=[[m.body(side+'\\'+j+'_finger_link').id for j in hands] for side in hands],
             followerRange=base.FOLLOWER_GRIPPER_OPEN-base.FOLLOWER_GRIPPER_CLOSE,
             gripCtrl=[base.SIM_GRIPPER_CTRL_CLOSE,base.SIM_GRIPPER_CTRL_OPEN],
             gripPos=[base.SIM_GRIPPER_QPOS_CLOSE,base.SIM_GRIPPER_QPOS_OPEN],
             judge=rule(e,a.physics,name))
    label=dict(object=obj,en=e.get_instruction().strip().capitalize(),zh=zh)
    return dict(xml=xml,meta=meta,cfg=cfg,label=label)


def sample(m,d,action=None,ts=None):
    return dict(a=action,t=d.time,q=d.qpos.copy(),v=d.qvel.copy(),ctrl=d.ctrl.copy(),
                tip=d.site_xpos[[m.site(x+'\\gripper').id for x in ('left','right')]].copy(),
                success=False if ts is None else bool(ts.reward>=1.0),last=bool(ts and ts.last()))


def trace(a,spec,m,d,actions):
    out=[sample(m,d)]
    for u in actions:
        act=np.asarray(u,dtype=spec.dtype)
        spec.validate(act)
        ts=a.step(act)
        out.append(sample(m,d,act.copy(),ts))
        if ts.last():
            break
    return out


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('out',type=Path)
    p.add_argument('--seed',type=int,default=0)
    p.add_argument('--paired',action='store_true')
    p.add_argument('--names',nargs='+',choices=list(NAMES))
    args=p.parse_args()
    assert mj.__version__=='3.17.0'
    assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=SOURCE,text=True).strip()==REV
    path=args.out/'fixtures'
    path.mkdir(exist_ok=True,parents=True)
    ids=[]
    for name in args.names or NAMES:
        a,e,m,d,spec,hold=make(name,args.seed)
        try:
            key=NAMES[name][0];ids.append(key)
            if args.paired:
                q=trace(a,spec,m,d,json.loads((path/(key+'.actions.json')).read_text()))
                assert q[-1]['last'] and q[-1]['success'],key
                (path/(key+'.paired.json')).write_text(dump(q))
                print(key,'native success at',len(q)-1,flush=True)
                continue
            x=snapshot(a,e,m,d,spec,hold,name,args.seed,path)
            (path/(key+'.json')).write_text(dump(x))
            print(key,x['cfg']['judge'],x['cfg']['changes'].keys(),flush=True)
            # A small joint movement on both sides, then release the grippers.
            actions=[]
            for i in range(75):
                u=hold.copy()
                if i>=18:
                    u[0]=-.12;u[7]=-.18;u[[6,13]]=spec.maximum[[6,13]]
                actions.append(u)
            rows=trace(a,spec,m,d,actions)
            assert not rows[-1]['success'] and not rows[-1]['last']
            (path/(key+'.negative.json')).write_text(dump(rows))
        finally:
            a.close()
    if not args.paired:
        assemble(path,args.out,'aloha',ids)
