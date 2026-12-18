"""Freeze a new DexHand Session for the web. No demonstrations or solutions."""
from pathlib import Path
import argparse, ast, gzip, hashlib, io, json, os, re, sys
import xml.etree.ElementTree as ET
import numpy as np
import mujoco as mj

tools = Path(__file__).resolve().parent
sys.path.insert(0, str(tools.parent))
from export import dump, visuals, meshes

PIN = "258a77cb323f930890cb553e6356f80cb6e6250b"
OUT = Path(os.environ.get("EXAM_OUT", tools.parents[2] / "web/blog/roboui/hand/media/benchmarks/exam"))
# Each job writes into its own directory, then bundle.py factors shared assets.
def simple(x):
    if isinstance(x, np.ndarray): return x.tolist()
    if isinstance(x, np.generic): return x.item()
    if isinstance(x, set): return sorted(x)
    raise TypeError(type(x).__name__)

def encode(s):
    # Serialize only the reset checkpoint. Preserve the identity of the Session,
    # checker, model and data, including references from benchmark helpers.
    instances = [s]
    def val(x):
        if x is s.model: return {"@": "model"}
        if x is s.data: return {"@": "data"}
        if isinstance(x, np.generic): return val(x.item())
        if isinstance(x, np.ndarray): return {"@":"array","dtype":x.dtype.str,"shape":x.shape,"v":x.tolist()}
        if isinstance(x, (float,str,int,bool)) or x is None: return x
        if isinstance(x, dict):
            if all(isinstance(k,str) for k in x) and '@' not in x:
                return {k:val(v) for k,v in x.items()}
            return {"@":"map","v":[[val(k),val(v)] for k,v in x.items()]}
        if isinstance(x, slice): return {"@":"slice","v":[val(x.start),val(x.stop),val(x.step)]}
        if isinstance(x, list):return list(map(val,x))
        if isinstance(x, (tuple,set,frozenset)):
            return {"@":type(x).__name__,"v": [val(v) for v in (sorted(x,key=repr) if isinstance(x,(set,frozenset)) else x)]}
        if isinstance(x,Path):return {"@":"path","v":x.name}
        if type(x).__module__.split('.')[0] in ("runtime","checker","shell","geometry","scene") and hasattr(x,"__dict__"):
            i=next((i for i,ins in enumerate(instances) if ins is x),None)
            if i is None:
                i=len(instances)
                instances.append(x)
            return {"@":"ref","v":i}
        raise ValueError('Unsupported state '+str(type(x)))
    objs=[]
    for o in instances:
        fields={}
        for k,v in vars(o).items():
            if k in ('xml','_renderer','renderer','_renderers'):
                fields[k]=None
            else:
                try:fields[k]=val(v)
                except Exception as e:raise ValueError((type(o),k,type(v),str(v)[:120])) from e
        objs.append({'module':type(o).__module__,'name':type(o).__name__,'fields':fields})
    return objs

def model_info(m):
    basic = """nu na nv nq nbody ngeom nsite ncam njnt nflex nflexvert nmocap neq
    actuator_ctrlrange actuator_gainprm actuator_trnid actuator_trntype body_dofadr
    body_dofnum body_gravcomp body_jntadr body_jntnum body_parentid body_rootid
    body_subtreemass dof_damping eq_solimp eq_solref eq_type flex_vertbodyid
    geom_aabb geom_bodyid geom_conaffinity geom_contype geom_pos geom_quat
    geom_rbound geom_size geom_type jnt_bodyid jnt_dofadr jnt_limited jnt_qposadr
    jnt_range jnt_type qpos0 site_bodyid body_mass body_pos body_quat geom_group
    site_pos jnt_axis""".split()
    scalars={f:getattr(m,f) for f in basic}
    opt={f:getattr(m.opt,f) for f in ('timestep','cone','gravity','disableflags','iterations','integrator')}
    names={k:[getattr(m,k)(i).name for i in range(getattr(m,'n'+short))]
           for k,short in [('joint','jnt'),('actuator','u'),('body','body'),('geom','geom'),('site','site'),('camera','cam')]}
    enums={e:{k:int(v) for k,v in getattr(mj,e).__members__.items()} for e in
           ('mjtState','mjtObj','mjtWarning','mjtJoint','mjtCone','mjtGeom','mjtEq','mjtDisableBit','mjtTrn')}
    return {"data":scalars,"opts":opt,"names":names,"enums":enums}

def make_light(s):
    """Rasters and pure display triangles never enter the physics solver.
    Retain geom numbering and all collision meshes. Verify physical parameters.
    """
    m=s.model
    tree=ET.fromstring(s.xml)
    # MuJoCo can infer inertia from visual meshes even with contype=0.
    # Bake that inference before reducing visual-only solver data.
    fmt=lambda v:' '.join(format(float(x),'.17g') for x in np.ravel(v))
    for compiler in tree.findall('compiler'):
        compiler.set('inertiafromgeom','auto')
    for body in tree.findall('.//worldbody//body'):
        name=body.get('name')
        if not name or body.find('inertial') is not None:continue
        geoms=body.findall('geom')
        if not any(g.get('mesh') for g in geoms):continue
        b=m.body(name)
        if b.mass[0]>0:
            body.insert(0,ET.Element('inertial',pos=fmt(b.ipos),quat=fmt(b.iquat),
              mass=fmt(b.mass),diaginertia=fmt(b.inertia)))
    in_use={int(m.geom_dataid[i]) for i in range(m.ngeom) if m.geom_type[i]==7 and
            (m.geom_contype[i] or m.geom_conaffinity[i] or i in m.pair_geom1 or i in m.pair_geom2)}
    for mesh in tree.findall('./asset/mesh'):
        name=mesh.get('name') or Path(mesh.get('file','')).stem
        if m.mesh(name).id in in_use:continue
        mesh.clear()
        mesh.attrib.update({'name':name,'vertex':'0 0 0 0.005 0 0 0 0.005 0 0 0 0.005'})
    for tex in tree.findall('./asset/texture'):
        name=tex.get('name') or Path(tex.get('file','')).stem
        typ=tex.get("type","2d")
        tex.clear()
        tex.attrib.update({'name':name,'type':typ,'builtin':'flat','width':'4','height':'4','rgb1':'.4 .4 .4','rgb2':'.4 .4 .4'})
    t=mj.MjModel.from_xml_string(ET.tostring(tree,encoding='unicode'))
    if s.__class__.__module__=="runtime" and hasattr(s, "shell") and hasattr(s, "model_sha256"):
        # The upstream build applies these three properties after compilation.
        for field in ("eq_solref","eq_solimp","dof_damping"):
            getattr(t,field)[:]=getattr(m,field)
    for f in ('nq','nv','nbody','njnt','nu','na','ngeom','nsite','nflexvert','nmesh','neq','ncam','nmocap'):
        assert getattr(m,f)==getattr(t,f),f
    for f in """jnt_type jnt_pos jnt_axis jnt_range jnt_stiffness body_mass body_inertia body_pos
                  body_quat body_ipos body_iquat geom_bodyid geom_contype geom_conaffinity geom_friction
                  body_gravcomp geom_solref geom_solimp dof_damping dof_armature dof_frictionloss
                  qpos0 actuator_gainprm actuator_biasprm actuator_ctrlrange actuator_trnid site_pos
                  eq_data eq_solimp eq_solref""".split():
        orig,now=getattr(m,f),getattr(t,f)
        if np.array_equal(orig,now):continue
        np.testing.assert_allclose(orig,now,atol=1e-12,rtol=1e-12,err_msg=f)
        now[:]=orig
    mask=(m.geom_contype!=0)|(m.geom_conaffinity!=0)
    for f in ['geom_size','geom_pos','geom_quat','geom_aabb','geom_rbound']:
        np.testing.assert_array_equal(getattr(m,f)[mask],getattr(t,f)[mask],err_msg=f)
    for i in in_use:
        for f in ('vert','face'):
            p=getattr(m,'mesh_'+f+'adr')[i]; q=getattr(t,'mesh_'+f+'adr')[i]
            n=getattr(m,'mesh_'+f+'num')[i];assert n==getattr(t,'mesh_'+f+'num')[i]
            np.testing.assert_array_equal(getattr(m,'mesh_'+f)[p:p+n],getattr(t,'mesh_'+f)[q:q+n])
    assert all(t.body(i).name==m.body(i).name for i in range(m.nbody))
    assert all(t.geom(i).name==m.geom(i).name for i in range(m.ngeom))
    # Zero the decorative texture payload. Materials and geometry for the camera
    # are exported from the untouched source simulation, never this copy.
    t.tex_data.fill(0)
    return t

def pack_sources(folder):
    files={}
    for src in sorted(folder.glob('*.py')):
        if src.stem in ('replay','rcb_dexhand'): continue
        text=src.read_text()
        # Rotation is used only when compiling the XML. The frozen model is
        # already compiled. Avoid a SciPy download for hand manipulation.
        text=text.replace('from scipy.spatial.transform import Rotation','Rotation = None  # XML authoring only')
        files[src.name]=text
    for base in ('essential_registry.json','instance.json','task.json'):
        if (folder/base).is_file():files[base]=(folder/base).read_text()
    for base in ("assets/manifest.json","assets/source/hario_mechanism.py","assets/usb_scene.json"):
        if (folder/base).is_file() and folder.name.startswith(("dexhand-grinder-","dexhand-usb-")):
            files[base]=(folder/base).read_text()
    return files

def main(args):
    assert mj.__version__=='3.4.0'
    folder=args.runtime.resolve()
    os.chdir(folder)
    sys.path.insert(0,str(folder))
    import runtime
    task=json.loads(Path("instance.json").read_text())['id']
    key=task+'-'+args.hand
    target=args.output.resolve()/key
    target.mkdir(parents=True,exist_ok=True)
    s=runtime.Session(task=task,instance=str(folder/'instance.json'),hand=args.hand)
    m,d=s.model,s.data
    assert not getattr(s,"actions",[]) and not getattr(s,"steps",0)
    ctrl=m.actuator_ctrlrange
    substeps=int(getattr(s,'substeps',round(getattr(s,'control_dt',m.opt.timestep)/m.opt.timestep)))
    start=s.status()
    assert not start.get('done') and not start.get('success')
    sv=int(mj.mjtState.mjSTATE_INTEGRATION)
    state=np.empty(mj.mj_stateSize(m,sv))
    mj.mj_getState(m,d,state,sv)
    checkpoint=encode(s)
    lite=make_light(s)
    binary=np.empty(mj.mj_sizeModel(lite),np.uint8)
    mj.mj_saveModel(lite,None,binary)
    test=mj.MjData(lite)
    mj.mj_setState(lite,test,state,sv)
    mj.mj_forward(lite,test)
    np.testing.assert_allclose(test.xpos,d.xpos,rtol=0,atol=1e-9)
    np.testing.assert_allclose(test.qpos,d.qpos,rtol=0,atol=1e-9)
    # At the first action, check that replacing decorative meshes has not
    # changed physics, including the exact order of the native contacts.
    a0=mj.MjData(m)
    mj.mj_setState(m,a0,state,sv)
    mj.mj_forward(m,a0)
    for i in range(8):
        mj.mj_step(m,a0);mj.mj_step(lite,test)
        np.testing.assert_array_equal(a0.qpos,test.qpos,err_msg='dynamics')
    print(key,len(binary)//1000,'kB',m.nu,m.ngeom,substeps,flush=True)
    (target/'model.mjb').write_bytes(binary)
    files=pack_sources(folder)
    blob=dict(model=model_info(m),state=state,flags=sv,objects=checkpoint,files=files)
    checked=json.dumps(blob,default=simple,separators=(',',':'),ensure_ascii=False,allow_nan=False)
    for var in ('DEXHAND_ASSET_DIR','WUJI_ASSET_DIR','TIANJI_ASSET_DIR','DEXHAND_TIANJI_DIR'):
        directory=os.environ.get(var)
        if directory: checked=checked.replace(str(Path(directory).resolve())+'/', 'assets/'+Path(directory).name+'/')
    if re.search('/Users/|/private/var/|/Volumes/',checked):
        at=re.search('/Users/|/private/var/|/Volumes/',checked).start()
        raise ValueError('machine path in export '+checked[at-45:at+75])
    (target/'session.json').write_text(checked)
    cams=[dict(name=m.cam(i).name,fov=m.cam_fovy[i],body=m.cam_bodyid[i],origin=d.cam_xpos[i],matrix=d.cam_xmat[i]) for i in range(m.ncam)]
    spec=json.loads(Path('instance.json').read_text())
    attrs=dict(id=key,task=task,hand=args.hand,revision=PIN,components=m.nu,dt=m.opt.timestep,substeps=substeps,
               title=spec.get('title'),instruction=spec.get('instruction',''),locked=task.startswith('essential_'),
               control=ctrl,labels=[m.joint(int(a[0])).name for a in m.actuator_trnid],initial=d.ctrl,bodyNames=[m.body(i).name for i in range(m.nbody)],
               origin=d.xpos,cameras=cams,budget=getattr(s,'max_control_steps',getattr(s,'max_rows',spec.get('max_steps',getattr(runtime,'MAX_TRAJECTORY_ROWS',0)))))
    (target/'config.json').write_text(json.dumps(attrs,default=simple,ensure_ascii=False,allow_nan=False))
    if not args.skip_visuals:
        from surfaces import printed
        geo=visuals(m,'dexjoco',printed(folder,meshes['dexjoco'],target/'art'))
        dump(target/'scene.json',geo)
        dump(target/'meshes.json.gz',meshes['dexjoco'])
    s.close()

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('runtime',type=Path)
    p.add_argument('hand',choices=['sharpa','wuji'])
    p.add_argument('output',type=lambda s:Path(s).resolve())
    p.add_argument('--skip-visuals',action='store_true')
    main(p.parse_args())
