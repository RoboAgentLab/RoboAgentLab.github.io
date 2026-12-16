"""Export the six SO101-Nexus manipulation scenes in their native joint mode."""
import argparse
from importlib.metadata import version
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET

import gymnasium as gym
import mujoco
import numpy as np
import so101_nexus.mujoco  # noqa: F401
from so101_nexus import object_slots
from so101_nexus.mujoco.pick_and_place import _PLACE_Z_SLACK

from roboui_assets import assemble
from roboui_fixtures import OUT, base_state, dump

FAMILY="nexus"
SEED=0
TASKS={
    "MuJoCoTouch-v1":("nexus-touch","Bring the tool tip close to the red cube.","将夹爪末端靠近红色方块。"),
    "MuJoCoPickLift-v1":("nexus-lift","Grasp the red cube and raise it by more than 5 cm.","夹住红色方块并抬高超过 5 厘米。"),
    "MuJoCoPickReturn-v1":("nexus-return","Hold the cube above 5 cm of lift and return the arm to its starting posture.","保持方块抬高超过 5 厘米，并让机械臂回到初始关节姿态。"),
    "MuJoCoPickAndPlace-v1":("nexus-place-v1","Leave the red cube still within 25 mm of the blue target center.","将红色方块放稳在蓝色目标中心 25 毫米以内。"),
    "MuJoCoPickAndPlace-v2":("nexus-place-v2","Leave the red cube on the blue disc. Release it and let it settle on the table.","把红色方块放到蓝色圆盘上，松开并让它在桌面上静止。"),
    "MuJoCoStackCube-v1":("nexus-stack","Stack the red cube on the blue cube. Release and hold still.","把红色方块放到蓝色方块上，松开并保持静止。"),
}

def create(name):
    if version('so101-nexus')!='0.12.1' or mujoco.__version__!='3.17.0':
        raise RuntimeError('Use SO101-Nexus 0.12.1 and MuJoCo 3.17.0.')
    # Keep the original MJCF precision. SaveLastXML rounds model constants.
    with patch.object(object_slots,'build_object_scene_xml', wraps=object_slots.build_object_scene_xml) as make_scene:
        env=gym.make(name)
        env.reset(seed=SEED)
    assert make_scene.call_count==1
    args=make_scene.call_args
    xml=object_slots.build_object_scene_xml(*args.args,**args.kwargs)
    return env,xml

def flatten(xml):
    root=ET.fromstring(xml)
    inc=root.find("include")
    path=Path(inc.get("file"))
    arm=ET.parse(path).getroot()
    meshdir=path.parent/arm.find("compiler").get("meshdir")
    root.remove(inc)
    root[1:1]=list(arm)
    if root.find("size") is None:
        ET.SubElement(root,"size")
    for el in root.findall(".//mesh[@file]"):
        p=meshdir/el.get("file")
        if not el.get("name"):
            el.set("name",p.stem)
        el.set("file",str(p.resolve()))
    for el in root.findall('compiler'):
        el.attrib.pop('meshdir',None)
    return ET.tostring(root,encoding='unicode')

def snapshot(name,env,xml):
    key,en,zh=TASKS[name]
    u=env.unwrapped
    m,d,c=u.model,u.data,u.config
    cfg=base_state(m,d)
    assert u.control_mode=='pd_joint_pos' and c.terminate_on_success
    assert m.nu==6 and u._N_SUBSTEPS==8 and env.action_space.dtype==np.float32
    assert m.nq==(20 if key=='nexus-stack' else 13) and m.neq==0
    assert np.array_equal(u._actuator_ids,np.arange(6))
    assert np.array_equal(u._joint_ids,np.arange(6))
    assert np.array_equal(m.jnt_qposadr[:7],np.arange(7))
    assert np.array_equal(m.jnt_dofadr[:7],np.arange(7))
    assert np.array_equal(u._arm_qvel_addrs,np.arange(5))
    assert len(u._obj_geom_ids)==1
    obj=m.geom(int(u._obj_geom_ids[0]))
    assert np.allclose(obj.size, .0125) and obj.type[0]==mujoco.mjtGeom.mjGEOM_BOX
    assert m.body_jntadr[obj.bodyid[0]]==6
    assert np.allclose(m.body_ipos[obj.bodyid[0]],0)
    xml=flatten(xml)
    raw=mujoco.MjModel.from_xml_string(xml)
    for field in ('body_pos','body_quat','geom_rgba','mat_rgba','geom_size','geom_pos','geom_quat','cam_pos',
                    'cam_quat','cam_fovy','geom_contype','geom_conaffinity','body_mass','body_inertia','geom_friction',
                    'geom_solref','dof_damping','jnt_range','actuator_gainprm','actuator_biasprm','actuator_ctrlrange'):
        before,now=getattr(raw,field).ravel(),getattr(m,field).ravel()
        assert before.shape==now.shape
        changed=np.flatnonzero(before!=now)
        if changed.size:
            cfg["changes"][field]=[[i,now[i]] for i in changed]
    rule=dict(kind=key.removeprefix('nexus-'),obj=obj.id,body=int(obj.bodyid[0]),gripper=sorted(u._gripper_geom_ids),
                jaw=sorted(u._jaw_geom_ids),force=c.robot.grasp_force_threshold,opposing=c.robot.grasp_opposing_normal_threshold,
                speed=c.robot.static_vel_threshold)
    if key=='nexus-touch':
        rule.update(radius=u._target_bounding_radius()+c.touch_margin)
    elif key in {'nexus-lift','nexus-return'}:
        rule.update(z0=u._initial_obj_z,lift=c.lift_threshold)
        if key=='nexus-return':
            rule.update(rest=u._return_qpos_deg,tolerance=c.return_threshold_deg)
    elif key=='nexus-stack':
        assert m.body_jntadr[m.body('cube_b').id]==7
        rule.update(half=u.cube_half_size,margin=c.stack_alignment_margin,lin=c.cube_static_lin_threshold,ang=c.cube_static_ang_threshold)
    else:
        rule.update(goal=u._target_body_id,lin=c.object_static_lin_threshold,ang=c.object_static_ang_threshold)
        if key.endswith('v1'):
            rule.update(radius=c.goal_thresh,ceiling=u._initial_obj_z+_PLACE_Z_SLACK)
        else:
            rule.update(radius=c.target_disc_radius,weight=u._placement_weights[0],
                minLoad=c.support_min_weight_fraction,eps=c.support_force_tolerance,relative=c.support_relative_force_tolerance,
                floor=u._floor_geom_id,disc=u._target_geom_id,robotGeoms=np.flatnonzero(u._placement_robot_geoms),
                dwell=c.placement_dwell_time)
    meta=dict(id=key,family=FAMILY,native=name,suite="SO101-Nexus",robot="SO-101",source="johnsutor/so101-nexus",
            sourceVersion="0.12.1",hasGrip=True,seed=SEED,runtime="runtime-3170",successMode="terminal",
            maxSteps=env.spec.max_episode_steps)
    cfg.update(meta,xml='world.xml',dt=m.opt.timestep,steps=u._N_SUBSTEPS,table=0,target=None,
               joints=[m.joint(i).name for i in range(5)],low=env.action_space.low, high=env.action_space.high,
               rule=rule,initialTCP=u._get_tcp_pose()[:3],hand=m.body(u._gripper_body_id).name,tcp=m.site(u._tcp_site_id).name,
               fingers=[m.body(i).name for i in (u._gripper_body_id,u._jaw_body_id)],wrist=u._wrist_cam_id)
    return dict(xml=xml,cfg=cfg,meta=meta,label=dict(en=en,zh=zh,object='cube'))

def trace(env):
    u=env.unwrapped
    d=u.data
    def frame():
        return dict(time=d.time,q=d.qpos.copy(),v=d.qvel.copy(),ctrl=d.ctrl.copy(),xyz=u._get_tcp_pose()[:3])
    rows=[frame()]
    q=d.ctrl.copy()
    for i in range(1,41):
        a=np.clip(q+np.sin(i*np.array([.05,.083,.11,.095,.17,.086]))*np.array([.22,.20,-.22,.1,.24,.9]),
                  env.action_space.low,env.action_space.high).astype(np.float32)
        _,_,term,trunc,info=env.step(a)
        assert not term and not trunc and not info['success']
        rows.append(dict(action=a,**frame()))
    return rows

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--snapshots',type=Path,required=True)
    ap.add_argument('--traces',type=Path)
    ap.add_argument('--out',type=Path,default=OUT)
    args=ap.parse_args()
    args.snapshots.mkdir(parents=True,exist_ok=True)
    if args.traces:
        args.traces.mkdir(parents=True,exist_ok=True)
    for name,(key,*_) in TASKS.items():
        print(name,flush=True)
        env,xml=create(name)
        try:
            (args.snapshots/(key+'.json')).write_text(dump(snapshot(name,env,xml)))
            if args.traces:
                (args.traces/(key+'.json')).write_text(dump(trace(env)))
        finally:
            env.close()
    assemble(args.snapshots,args.out,FAMILY,[v[0] for v in TASKS.values()])
