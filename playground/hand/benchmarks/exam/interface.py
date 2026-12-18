"""MuJoCo 3.4 read bindings used by the packaged DexHand Session and checker.

The worker loads a trusted, revision-pinned Python bundle and a compiled model.
No user Python, dynamic task paths, uploaded checkpoints or evaluation answers.
"""
from pathlib import Path
from types import SimpleNamespace as NS
import importlib
import json
import math
import sys
import numpy as np

import oxs_wasm as wasm

def configure(spec):
    global model
    for key, info in spec['enums'].items():
        globals()[key] = NS(**info)
    model = MjModel(spec)

class MjModel:
    def __init__(self, spec):
        for key, val in spec['data'].items():
            setattr(self, key, np.array(val) if isinstance(val,list) else val)
        self.opt=NS(**spec['opts'])
        self.opt.gravity=np.asarray(self.opt.gravity)
        for typ, names in spec['names'].items():
            records=[NS(id=i,name=n) for i,n in enumerate(names)]
            table={x.name:x for x in records if x.name}
            def entry(k,items=records,keys=table):
                if isinstance(k,str): return keys[k]
                return items[int(k)]
            setattr(self,typ,entry)
        for i in range(self.nbody):
            self.body(i).dofadr=self.body_dofadr[i:i+1]
            self.body(i).jntadr=self.body_jntadr[i:i+1]
        for i in range(self.njnt):
            self.joint(i).qposadr=self.jnt_qposadr[i:i+1]
            self.joint(i).dofadr=self.jnt_dofadr[i:i+1]
            self.joint(i).range=self.jnt_range[i]
            self.joint(i).type=self.jnt_type[i:i+1]
        for i in range(self.ngeom):
            self.geom(i).bodyid=self.geom_bodyid[i:i+1]
            self.geom(i).size=self.geom_size[i]

class Contacts:
    def __init__(self, p):
        self._data=p
        ints=p[:,:6].astype(np.int32)
        self.geom, self.flex = ints[:,:2],ints[:,2:4]
        self.geom1,self.geom2 = self.geom.T
        self.dim, self.efc_address = ints[:,4],ints[:,5]
        self.dist,self.pos,self.frame,self._wrench=p[:,6],p[:,7:10],p[:,10:19],p[:,19:25]
    def __len__(self):return len(self.dim)
    def __getitem__(self, k):
        if isinstance(k,slice): return Contacts(self._data[k])
        return NS(geom1=self.geom1[k],geom2=self.geom2[k],geom=self.geom[k],flex=self.flex[k],
                  dim=self.dim[k],efc_address=self.efc_address[k],dist=self.dist[k],pos=self.pos[k],frame=self.frame[k])

def doubles(packet):
    return np.frombuffer(packet.to_py(),dtype=np.float64)

class MjData:
    def __init__(self, m):
        self.m=m
        self.layout=[
            ('qpos',m.nq,0),('qvel',m.nv,0),('qacc',m.nv,0),('qacc_warmstart',m.nv,0),
            ('qfrc_applied',m.nv,0),('qfrc_bias',m.nv,0),('ctrl',m.nu,0),
            ('xpos',m.nbody,3),('xquat',m.nbody,4),('xmat',m.nbody,9),('xipos',m.nbody,3),
            ('cvel',m.nbody,6),('_velocity',m.nbody,6),('geom_xpos',m.ngeom,3),
            ('geom_xmat',m.ngeom,9),('site_xpos',m.nsite,3),('site_xmat',m.nsite,9),
            ('flexvert_xpos',m.nflexvert,3)]
        for key,n,r in self.layout:
            setattr(self,key,np.empty((n,r) if r else n,np.float64))
        self.warning=[NS(number=0) for _ in range(mjtWarning.mjNWARNING)]
        self.refresh(0)
    def refresh(self, mode):
        a=doubles(wasm.advance(mode,self.ctrl,self.qfrc_applied))
        self.time=float(a[1])
        self.ncon=int(a[2])
        self.nefc=int(a[3])
        k=4
        for item in self.warning:
            item.number=int(a[k])
            k+=1
        for key,n,r in self.layout:
            end=k+n*(r or 1)
            getattr(self,key).reshape(-1)[:]=a[k:end]
            k=end
        self.efc_force=a[k:k+self.nefc]
        k+=self.nefc
        self.contact=Contacts(a[k:].reshape(self.ncon,25))
    def body(self,name):
        k=self.m.body(name).id
        return NS(id=k,name=self.m.body(k).name,xpos=self.xpos[k],xmat=self.xmat[k],xquat=self.xquat[k],xipos=self.xipos[k],cvel=self.cvel[k])
    def geom(self,name):
        k=self.m.geom(name).id
        return NS(id=k,xpos=self.geom_xpos[k],xmat=self.geom_xmat[k])
    def site(self,name):
        k=self.m.site(name).id
        return NS(id=k,xpos=self.site_xpos[k],xmat=self.site_xmat[k])

def mj_step(m,d):d.refresh(1)
def mj_forward(m,d):d.refresh(2)
def mj_kinematics(m,d):d.refresh(3)
def mj_flex(m,d):d.refresh(4)
def mj_contactForce(m,d,i,v):v[:]=d.contact._wrench[i]
def mj_objectVelocity(m,d,kind,i,v,local):
    assert kind==mjtObj.mjOBJ_BODY
    v[:]=d._velocity[i]
    if local:
        v.reshape(2,3)[:]=v.reshape(2,3) @ d.xmat[i].reshape(3,3)
def mj_geomDistance(m,d,i,j,cap,segment):
    dist=wasm.distance(int(i),int(j),float(cap))
    if segment is not None:segment[:]=doubles(wasm.closest())
    return dist
def mj_name2id(m,kind,name):
    try:return {mjtObj.mjOBJ_BODY:m.body,mjtObj.mjOBJ_SITE:m.site,mjtObj.mjOBJ_GEOM:m.geom,
                mjtObj.mjOBJ_JOINT:m.joint,mjtObj.mjOBJ_CAMERA:m.camera}[kind](name).id
    except KeyError:return -1
def mju_mat2Quat(dst,src):dst[:]=doubles(wasm.quat(*map(float,src.reshape(-1))))
def mju_quat2Mat(dst,src):dst[:]=doubles(wasm.rotation(*map(float,src.reshape(-1))))
def mj_stateSize(m,flags):return wasm.size(int(flags))
def mj_getState(m,d,out,flags):out[:]=doubles(wasm.state(int(flags)))

def restore(objects):
    instances=[]
    for v in objects:
        typ=getattr(importlib.import_module(v['module']),v['name'])
        instances.append(typ.__new__(typ))
    data=MjData(model)
    def load(x):
        if isinstance(x,list):return [load(v) for v in x]
        if not isinstance(x,dict):return x
        key=x.get('@')
        if not key:return {k:load(v) for k,v in x.items()}
        if key=='data':return data
        if key=='model':return model
        if key=='ref':return instances[x['v']]
        if key=='map':return {load(k):load(v) for k,v in x['v']}
        if key=='array':return np.asarray(x['v'],dtype=x['dtype']).reshape(x['shape'])
        if key=='path':return Path(x['v'])
        if key=='slice':return slice(*x['v'])
        return {'tuple':tuple,'frozenset':frozenset,'set':set}[key](map(load,x['v']))
    for obj,spec in zip(instances,objects):
        vars(obj).update(load(spec['fields']))
    return instances[0]

def clean(x):
    if isinstance(x,np.ndarray):return clean(x.tolist())
    if isinstance(x,np.generic):return clean(x.item())
    if isinstance(x,(tuple,list,set)):return [clean(v) for v in x]
    if isinstance(x,dict):return {str(k):clean(v) for k,v in x.items()}
    if isinstance(x,float) and not math.isfinite(x):return None
    return x

def init(folder):
    global objects
    folder=Path(folder)
    raw=json.loads((folder/'init.json').read_text())
    configure(raw['model'])
    objects=raw['objects']

def reset():
    global session
    session=restore(objects)
    return report()

def report():
    r=clean(session.status())
    d=session.data
    if np.any(~np.isfinite(d.qpos)) or np.any(~np.isfinite(d.qvel)):
        raise ValueError('Nonfinite simulation state')
    return json.dumps(r,separators=(',',':'),allow_nan=False)

def execute(block,rows):
    # Native Session.step owns the substeps, intermediate guards and terminal
    # conditions. For high-rate rigs, group targets to reduce Python/JS crossings.
    a=doubles(block).reshape(rows,model.nu)
    count=0
    for row in a:
        outcome=session.step(row)
        count+=1
        if getattr(session,'success',False) or getattr(session,'done',False) or (
                isinstance(outcome,dict) and outcome.get("done")):break
    return count
