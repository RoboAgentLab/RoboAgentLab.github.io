"""Isolated tests of aloha_sim's native reward at specified states.

These fixtures are NOT controller trajectories. They never enter runtime
packs, attempt records, agent scores, videos or published leaderboard data.
"""
import argparse
from pathlib import Path
import numpy as np
import mujoco as mj
from export_roboui_aloha import make, rule, NAMES, dump, task_names


def free(m,b):
    while b and m.body_jntadr[b]<0:
        b=m.body_parentid[b]
    j=m.body_jntadr[b]
    assert j>=0 and m.jnt_type[j]==0
    return int(m.jnt_qposadr[j])


def move_point(m,d,b,p,x):
    j=free(m,b)
    d.qpos[j:j+3]+=np.array(x)-p
    mj.mj_forward(m,d)


def place(m,d,b,x):
    move_point(m,d,b,d.xpos[b],x)


def poses(a,e,m,d,name):
    judge=rule(e,a.physics,name)
    rng=np.random.default_rng(218)
    kind=judge['kind']
    b=judge['body']
    samples=[]
    def sample(label):
        mj.mj_forward(m,d)
        score=bool(e.get_reward(a.physics))
        samples.append(dict(test=label,q=d.qpos.copy(),v=d.qvel.copy(),success=score))
        return score

    assert not sample('initial')
    d.qvel[:]=0
    mj.mj_forward(m,d)
    if kind=='wrap':
        start=d.qpos.copy()
        root=free(m,b)
        # Probe all three cable zones in isolation, together, and after
        # rotating the entire headphone frame. Only the evaluator is under test.
        def arrangement(height,sequence,angle,jitter):
            d.qpos[:]=start
            quat=np.array([np.cos(angle/2),0.,0.,np.sin(angle/2)])
            mj.mju_mulQuat(d.qpos[root+3:root+7],quat,start[root+3:root+7])
            mj.mj_forward(m,d)
            d.qpos[root+2]+=height-d.xipos[b,2]
            mj.mj_forward(m,d)
            R=d.ximat[b].reshape(3,3)@judge['offset']
            for i,child in enumerate(m.flex_vertbodyid[1:]):
                j=m.body_jntadr[child]
                assert m.body_jntnum[child]==3 and np.array_equal(m.jnt_axis[j:j+3],np.eye(3))
                loc=judge['zones'][sequence[i%len(sequence)]][0]['c']
                x=d.xipos[b]+R@(loc+jitter+rng.normal(0,.002,3))
                addr=m.jnt_qposadr[j]
                d.qpos[addr:addr+3]+=d.xmat[child].reshape(3,3).T@(x-d.flexvert_xpos[i+1])
            return sample('wire in zones')
        for a0 in (0.,.5,-1.4,2.7):
            for seq in ([0],[1],[2],[0,1],[1,2],[0,2],[0,1,2]):
                arrangement(.12,seq,a0,0.)
            for _ in range(18):
                arrangement(.1,[1,0,2],a0,rng.uniform(-.055,.055,3))
        assert not arrangement(.079999,[0,1,2],0.,0.)
        assert arrangement(.080001,[0,1,2],0.,0.)
    elif kind=='fold':
        # Test the native corner metric either side of the 5 cm threshold.
        # qpos here contains three Cartesian slides for each vertex.
        original=d.qpos.copy()
        loc=d.xipos.copy()
        left,far_left,right,far_right=judge['corners']
        def shift(near,far,dx):
            j=m.body_jntadr[far]
            assert m.body_jntnum[far]==3 and np.array_equal(m.jnt_axis[j:j+3],np.eye(3))
            q=m.jnt_qposadr[j]
            delta=loc[near]-loc[far]+np.array([dx,0,0])
            d.qpos[q:q+3]=original[q:q+3]+d.xmat[far].reshape(3,3).T@delta
        for dx in (0,.049999,.050001,.075):
            for dy in (0,.049999,.050001,.075):
                shift(left,far_left,dx)
                shift(right,far_right,dy)
                assert sample('edge distances')==(max(dx,dy)<judge['threshold'])
        shift(left,far_left,0)
        shift(right,far_right,0)
    elif kind=='overlap':
        # Align the long axis of a pen with the centres of its two goal boxes.
        dest=judge['dest']
        boxes=judge['target']
        item=judge['item']['boxes'][0]
        ix=free(m,b)
        if len(boxes)==2:
            q=d.qpos[ix+3:ix+7]
            q[:]=[1,0,0,0]
            mj.mj_forward(m,d)
            normal=(d.xmat[b].reshape(3,3)@item['r'])[:,int(np.argmax(item['h']))]
            mj.mju_quatZ2Vec(q,normal)
            q[1:]*=-1
            mj.mj_forward(m,d)

        def center(obj):
            return d.xpos[b]+d.xmat[b].reshape(3,3)@obj['c']

        target=d.xpos[dest]+d.xmat[dest].reshape(3,3)@np.mean([box['c'] for box in boxes],axis=0)
        move_point(m,d,b,center(item),target)
        assert sample('in target'),name
        inside=d.qpos.copy()
        for off in range(3):
            d.qpos[:]=inside
            d.qpos[ix+off]+=.50
            assert not sample('outside')
        for i in range(32):
            d.qpos[:]=inside
            q=rng.normal(size=4)
            d.qpos[ix+3:ix+7]=q/np.linalg.norm(q)
            # Rotate the container as well as the movable object.
            it=free(m,dest)
            angle=rng.uniform(-np.pi,np.pi)
            d.qpos[it+3:it+7]=[np.cos(angle/2),0,0,np.sin(angle/2)]
            mj.mj_forward(m,d)
            target=d.xpos[dest]+d.xmat[dest].reshape(3,3)@np.mean([box['c'] for box in boxes],axis=0)
            move_point(m,d,b,center(item),target+rng.uniform(-.11,.11,3))
            sample('rotated pair')
        d.qpos[:]=inside
    elif kind=='letters':
        for items in judge['letters'].values():
            for item in items:
                b=item['body']
                place(m,d,b,[d.xpos[b][0],-.23,.03])
        assert not sample('empty target')
        for i,key in enumerate(judge['required']):
            place(m,d,judge['letters'][key][0]['body'],[-.11+i*.13,.16,.03])
            assert sample('required letter')==(i==len(judge['required'])-1)
        for key,items in judge['letters'].items():
            if key not in judge['required']:
                before=d.qpos.copy()
                place(m,d,items[0]['body'],[.2,.16,.03])
                assert not sample('extra letter')
                d.qpos[:]=before
                mj.mj_forward(m,d)
    elif kind in ['rack','contact']:
        dest=judge['dest']
        xy=d.xpos[dest][:2].copy()
        for dz in np.arange(.32,-.02,-.001):
            place(m,d,b,[*xy,d.xpos[dest][2]+dz])
            if e.get_reward(a.physics):
                assert sample('first contact')
                break
        else:
            raise RuntimeError('contact not located')
        contact=d.qpos.copy()
        d.qpos[free(m,b)+2]+=.06
        assert not sample('above contact')
        d.qpos[:]=contact
    elif kind=='marker':
        i,j=judge['q']
        d.qpos[j:j+2]+=[.08,-.11]
        for k in [i,j]:
            d.qpos[k+2]+=.03
            for step in range(120):
                d.qpos[k+2]-=.0005
                mj.mj_forward(m,d)
                if e._is_object_on_table(a.physics,e._get_all_elements_in_contact_with_prop(
                        a.physics,e._pen_props[[i,j].index(k)])):
                    break
        assert sample('cap clear on table')
        d.qvel[judge['v'][0]+3]=.025
        assert not sample('rotating')
        d.qvel[:]=0
        settled=d.qpos.copy()
        d.qpos[j+2]+=.08
        assert not sample('cap airborne')
        d.qpos[:]=settled
    else:
        raise ValueError(kind)
    assert sample('stationary')
    for v in judge.get('v',[]):
        for speed in (.00099,.001,.021):
            d.qvel[v]=speed
            sample('velocity threshold')
        d.qvel[v]=0
    assert {x['success'] for x in samples}=={False,True}
    return samples


def main():
    p=argparse.ArgumentParser()
    p.add_argument('fixtures',type=Path)
    p.add_argument('--names',nargs='+',choices=list(NAMES))
    args=p.parse_args()
    args.fixtures.mkdir(exist_ok=True,parents=True)
    for name in args.names or task_names():
        if name in ('LaptopClose','DrawerOpen'):
            continue
        a,e,m,d,_,_=make(name,0)
        try:
            data=poses(a,e,m,d,name)
            print(name,len(data),sum(x['success'] for x in data),flush=True)
            (args.fixtures/(NAMES[name][0]+'.predicate.json')).write_text(dump(data))
        finally:
            a.close()


if __name__=='__main__':
    main()
