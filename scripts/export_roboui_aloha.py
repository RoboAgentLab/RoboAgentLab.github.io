"""Export fixed-reset scenes and independent action receipts from aloha_sim.

Use a clean google-deepmind/aloha_sim checkout at bacf7cb, dm-control
1.0.50 and MuJoCo 3.17.0 for the first 19 tasks. Then export the cable
task to the same fixtures directory with dm-control 1.0.53 and MuJoCo
4.1.0. The 4.1.0 run combines the two sets without changing any model.
No cameras or task logic are changed upstream.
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

CABLE='DesktopWrapHeadphone'
NAMES.update({
    'TowelFoldInHalf': ('aloha-towel', 'pink towel', '把粉色毛巾从远侧向近侧对折'),
    'BlocksSpelling': ('aloha-blocks', 'letter blocks', '将字母 A 和 I 放在桌面上半部'),
    'BowlOnRack': ('aloha-rack', 'bowl', '将碗放在架子上'),
    'DiningPlaceBananaInBowl': ('aloha-dining-banana', 'banana', '把香蕉放到碗里'),
    'DiningPlaceMugOnPlate': ('aloha-dining-mug', 'red mug', '把红杯放到盘子上'),
    'DiningPlacePenInContainer': ('aloha-dining-pen', 'pen', '把笔放到白色杯子里'),
    'HandOverBanana': ('aloha-handover-banana', 'banana', '传递香蕉并放进碗里'),
    'HandOverPen': ('aloha-handover-pen', 'pen', '传递笔并放进容器'),
    'MarkerRemoveLid': ('aloha-marker', 'marker', '拔下记号笔的笔帽'),
})
for tool, en, cn in [('Screwdriver','screwdriver','螺丝刀'), ('Magnifier','magnifier','放大镜'),
                     ('CanOpener','can opener','开罐器'), ('Scissors','scissors','剪刀')]:
    for side, side_cn in [('Left','左'),('Right','右')]:
        name='ToolsPlace'+tool+'In'+side+'Compartment'
        NAMES[name]=('aloha-'+en.replace(' ','-')+'-'+side.lower(), en, '将'+cn+'放入工具盒的'+side_cn+'格')


NAMES[CABLE]=('aloha-headphones', 'headphones', '拿起耳机，把线缠绕在耳机上')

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


def task_names():
    if mj.__version__=='4.1.0':
        return [CABLE]
    if mj.__version__=='3.17.0':
        return [k for k in NAMES if k!=CABLE]
    raise ValueError('Unsupported ALOHA runtime: '+mj.__version__)


def make(name,seed):
    assert name in task_names(), (name,mj.__version__)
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



def object_rule(e,p,name):
    if name=='TowelFoldInHalf':
        from aloha_sim.tasks import towel_fold_in_half
        m=p.model.ptr
        assert m.nflex==1 and m.flex_dim[0]==2 and m.flex_vertnum[0]==256
        assert not m.flex_vert.any() and m.flex_elemnum[0]==450
        ids=m.flex_vertbodyid.copy()
        corners=[0,e._towel_width-1,(e._towel_width-1)*e._towel_height,e._towel_width*e._towel_height-1]
        assert all(m.body(int(ids[i])).name.endswith('/towel_'+str(i)) for i in corners)
        assert np.array_equal(p.data.flexvert_xpos,p.data.xpos[ids])
        return dict(kind='fold',body=int(ids[0]),corners=ids[corners],
                    threshold=towel_fold_in_half._EDGE_DISTANCE_THRESHOLD,
                    vertices=ids,triangles=m.flex_elem.copy(),color=m.flex_rgba[0,:3].copy())
    from aloha_sim.tasks import blocks_spelling, marker_remove_lid, tools_in_caddy
    from aloha_sim.utils import oobb_utils
    m=p.model.ptr
    d=p.data.ptr

    def body(prop):
        return int(p.bind(prop.mjcf_model.find_all('body')[0]).element_id)

    def base(prop):
        free=p.bind(mjcf.get_frame_freejoint(prop.mjcf_model))
        return int(m.jnt_qposadr[free.element_id])

    def geoms(prop):
        return list(map(int,p.bind(prop.mjcf_model.find_all('geom')).element_id))

    def coords(x):
        result=np.empty(9)
        mj.mju_quat2Mat(result,np.array(x.rotation,dtype=float))
        return dict(c=x.position, r=result.reshape(3,3), h=x.half_extents)

    def moving_box(prop):
        b=body(prop)
        gs=geoms(prop)
        assert not set(m.body_weldid[m.geom_bodyid[gs]])-{m.body_weldid[b]}
        rb=d.xmat[b].reshape(3,3).T
        boxes=[]
        for o in oobb_utils.get_oobb(p.model,p.data,b,gs):
            k=coords(o)
            k['c']=rb@(k['c']-d.xpos[b])
            k['r']=rb@k['r']
            boxes.append(k)
        return dict(body=b,boxes=boxes)

    def stationary(props):
        return dict(v=[root_velocity_idx(prop,p) for prop in props],tol=success._QVEL_TOL)

    def overlap(prop,target,boxes,props):
        return dict(kind='overlap',body=body(prop),dest=body(target),target=[coords(o) for o in boxes],
                    item=moving_box(prop),**stationary(props))

    def touch(a,b):
        return dict(kind='contact',body=body(a),dest=body(b),a=geoms(a),b=geoms(b),**stationary([a,b]))

    if name==CABLE:
        from aloha_sim.tasks import desktop_wrap_headphone as wrap
        from dm_control.utils import transformations
        root=e._headphone_prop.mjcf_model
        skull=root.find('body','headphone')
        # This revision falls back to the cable flex edges (no B_ geoms).
        assert not any(part.find_all('geom') for part in root.find_all('body') if 'B_' in part.name)
        assert m.nflex==1 and m.flex_dim[0]==1 and m.nflexedge==19
        return dict(kind='wrap',body=int(p.bind(skull).element_id),threshold=wrap._LIFT_HEIGHT,
                    edges=m.flex_edge.copy(),radius=float(m.flex_radius[0]),color=m.flex_rgba[0,:3].copy(),
                    offset=transformations.quat_to_mat(wrap.BOX_ROTATION)[:3,:3],
                    zones=[[coords(o) for o in items] for items in (wrap.TOP_OOBB,wrap.FRONT_OOBB,wrap.BEHIND_OOBB)])
    if name.startswith('DiningPlace'):
        setting=e._object_sets[e._task_id]
        obj,dest=setting['object'],setting['receptacle']
        if setting['reward']=='bbox':
            return overlap(obj,dest,setting['overlap_boxes'],[obj,dest])
        assert setting['reward']=='contact'
        return touch(obj,dest)
    if name.startswith('HandOver'):
        # The released suite enables the overlap branch. The native reward
        # does not verify a right-to-left transfer in this configuration.
        assert e._reward_based_on_overlap and not e._reward_requires_handover
        obj,dest=e._object_prop,e._container_prop
        return overlap(obj,dest,e._overlap_boxes,[obj,dest])
    if name.startswith('ToolsPlace'):
        props=[e._caddy_prop,e._screwdriver_prop,e._magnifier_prop,e._can_opener_prop,
               e._thumb_drive_prop,e._scissors_prop]
        tool=getattr(e,'_'+e._target_tool+'_prop')
        boxes=getattr(tools_in_caddy,'_'+e._target_compartment.upper()+'_COMPARTMENT_OOBB')
        return overlap(tool,e._caddy_prop,boxes,props)
    if name=='BowlOnRack':
        a,b=e._dish_prop,e._rack_prop
        return dict(touch(a,b),kind='rack',q=[base(a),base(b)],center=e._requires_centering)
    if name=='BlocksSpelling':
        assert e._target_letters=='AI'
        letters={key:[moving_box(x) for x in value] for key,value in e._letter_props.items()}
        return dict(kind='letters',body=letters['A'][0]['body'],target=coords(blocks_spelling.target_oobb),
                    letters=letters,required=list(e._target_letters))
    if name=='MarkerRemoveLid':
        parts=e._pen_props
        ids=lambda elements: list(map(int,e._get_geometry_ids(elements,p)))
        return dict(kind='marker',body=body(parts[0]),dest=body(parts[1]),q=[base(prop) for prop in parts],
                    v=[root_velocity_idx(prop,p) for prop in parts],parts=[geoms(prop) for prop in parts],
                    table=ids(e._table),hands=ids(e._left_gripper)+ids(e._right_gripper),
                    threshold=marker_remove_lid._PEN_AWAY_THRESHOLD,
                    tol=marker_remove_lid._ZERO_LINEAR_VELOCITY_TOLERANCE)
    raise ValueError(name)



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
    return object_rule(e,p,name)


def snapshot(a,e,m,d,spec,hold,name,seed,path):
    xml,changes=scene(e,m,path)
    key,obj,zh=NAMES[name]
    meta=dict(id=key,native=name,suite='ALOHA Sim',family='aloha',source='google-deepmind/aloha_sim',
              sourceVersion=REV[:7],seed=seed,robot='ALOHA 2',rotation=True,hasGrip=True,
              runtime='runtime-410' if name==CABLE else 'runtime-3170',
              maxSteps=round(80/e.control_timestep),successMode='first-hit',arms=2)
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
    if name==CABLE:
        cfg['state']['plastic']=d.plastic.copy()
    instruction=e.get_instruction().strip()
    if name==CABLE:
        # Both phases need to be visible when copying one prompt at reset.
        instruction='Lift the headphones and wind the cable around them'
    label=dict(object=obj,en=instruction[0].upper()+instruction[1:],zh=zh)
    return dict(xml=xml,meta=meta,cfg=cfg,label=label)


def sample(m,d,action=None,ts=None):
    row=dict(a=action,t=d.time,q=d.qpos.copy(),v=d.qvel.copy(),ctrl=d.ctrl.copy(),
                tip=d.site_xpos[[m.site(x+'\\gripper').id for x in ('left','right')]].copy(),
                success=False if ts is None else bool(ts.reward>=1.0),last=bool(ts and ts.last()))
    if m.nflex==1 and m.flex_dim[0]==1:
        # Retain native integration state in offline receipts only. Never
        # re-anchor a live browser session or an agent episode.
        assert m.jnt_qposadr[19]==31 and m.jnt_dofadr[19]==29
        assert all('B_' in m.body(m.jnt_bodyid[j]).name for j in range(19,m.njnt))
        # The flexible wire retains material history between actions.
        # Reconstruct the *full* previous state in one-step checks.
        assert d.plastic.size>0 and np.array_equal(d.eq_active,m.eq_active0)
        row.update(warm=d.qacc_warmstart.copy(),plastic=d.plastic.copy(),wire=d.flexvert_xpos.copy(),
                   headset=d.xipos[m.body('Razer_Kraken_Pro_headset_Full_size_Black/headphone').id].copy(),
                   contacts=d.ncon)
    return row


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
    assert not args.paired or mj.__version__=='3.17.0'
    assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=SOURCE,text=True).strip()==REV
    path=args.out/'fixtures'
    path.mkdir(exist_ok=True,parents=True)
    ids=[]
    names=args.names or (['DrawerOpen','LaptopClose'] if args.paired else task_names())
    for name in names:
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
            print(key,x['cfg']['judge']['kind'],x['cfg']['changes'].keys(),flush=True)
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
        if not args.names and mj.__version__=='4.1.0':
            for name,(key,_,_) in NAMES.items():
                meta=json.loads((path/(key+'.json')).read_text())['meta']
                assert meta['seed']==args.seed and meta['sourceVersion']==REV[:7]
                assert meta['runtime']==('runtime-410' if name==CABLE else 'runtime-3170')
            ids=[v[0] for v in NAMES.values()]
        assemble(path,args.out,'aloha',ids)
