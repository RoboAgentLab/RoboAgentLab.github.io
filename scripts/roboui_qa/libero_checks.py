"""Offline tests of LIBERO predicates at synthetic static configurations.
These states are never exposed to the player or counted as agent episodes.
"""
from pathlib import Path
import argparse
import json
import numpy as np
from export_roboui_libero import SEED, cases, sample, dump


def check(snapshots, traces, selected):
    for group, number, task in cases():
        key = f"lib-{group}-{number:02d}"
        if selected and key not in selected:
            continue
        cfg = json.loads((snapshots / (key+".json")).read_text())["cfg"]
        w = sample(task, SEED)
        try:
            e = w.env
            m, d = e.sim.model._model, e.sim.data._data
            d.qpos[:] = cfg['state']['qpos']
            e.sim.forward()
            initial = d.qpos.copy()
            goals = e.parsed_problem["goal_state"]
            result = []
            def test():
                item = dict(q=d.qpos.copy(), hit=bool(e._check_success()),
                            rules=[bool(e._eval_predicate(t)) for t in goals])
                result.append(item)
                return item["hit"]
            assert not test()
            def forward():
                e.sim.forward()
            def target(i, rule):
                if "joints" in rule:
                    delta = .005 if rule["comparison"] in ("gt", "ge") else -.005
                    d.qpos[rule["joints"]] = rule["threshold"] + delta
                    forward()
                    return
                body = rule["body"]
                joint = m.body_jntadr[body]
                assert joint>=0 and m.jnt_type[joint]==0
                addr = m.jnt_qposadr[joint]
                if "site" in rule:
                    p = d.site_xpos[rule["site"]].copy()
                    if rule["op"]=="on":
                        R = d.site_xmat[rule["site"]].reshape(3,3)
                        p += R.T @ np.array([0,0,rule["size"][2]+.02])
                else:
                    p = d.xpos[rule["targetBody"]].copy()
                if rule.get("a"):
                    # Locate a contact point satisfying the author's collision test.
                    # Vary test points only in the offline Python fixture.
                    k = rule.get('site')
                    span = .10 if k is not None else .21
                    for dx,dy in ((0,0),(.012,0),(-.012,0),(0,-.017),(0,.016),(.022,0),(-.025,0)):
                        for dz in np.arange(span, -.045, -.001):
                            d.qpos[addr:addr+3] = p+[dx,dy,dz]
                            forward()
                            if e._eval_predicate(goals[i]):
                                return
                d.qpos[addr:addr+3] = p
                forward()
            for i,r in sorted(enumerate(cfg["rules"]), key=lambda x: {"in":1,"on":2}.get(x[1]["op"],0)):
                target(i,r)
                test()
            if not test():
                print("NO MATCH", key, result[-1]["rules"], flush=True)
            else:
                result.pop()
            # Remove one clause at a time, including states already true at reset.
            good=d.qpos.copy()
            for i,r in enumerate(cfg["rules"]):
                d.qpos[:]=good
                if "joints" in r:
                    delta = -.005 if r["comparison"] in ("gt","ge") else .005
                    d.qpos[r["joints"]] = r["threshold"]+delta
                else:
                    a=m.jnt_qposadr[m.body_jntadr[r["body"]]]
                    d.qpos[a+2]+=.35
                forward()
                if test(): print("NEGATIVE MATCH",key,i,flush=True)
            (traces/(key+".checks.json")).write_text(dump(result))
            print(key,sum(t["hit"] for t in result),len(result), flush=True)
        finally:
            w.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshots", required=True, type=Path)
    parser.add_argument("--traces", required=True, type=Path)
    parser.add_argument("--only", nargs="*")
    args=parser.parse_args()
    check(args.snapshots,args.traces,args.only)
