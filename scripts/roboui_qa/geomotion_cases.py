"""Build synthetic observations for predicate parity. Never used as runs."""
from types import SimpleNamespace as NS
import numpy as np


def predicate_cases(env, cfg):
    """Compare native rules on common observations, including adverse histories."""
    m = env.sim.model._model
    s = cfg["rp"]
    goals = s["goals"]
    first = next(iter(goals))
    table = m.geom("table_collision").id
    zeros = np.zeros
    bodies = cfg["bodies"]
    q, v = zeros(m.nq), zeros(m.nv)
    data = NS(body_xpos=zeros((m.nbody, 3)), body_xmat=zeros((m.nbody, 9)),
              get_joint_qpos=lambda k: q[m.joint(k).qposadr[0]],
              get_joint_qvel=lambda k: v[m.joint(k).dofadr[0]:m.joint(k).dofadr[0]+6]
              if m.joint(k).type[0] == 0 else v[m.joint(k).dofadr[0]])
    # Bind the unmodified evaluator to a read-only model and synthetic arrays.
    class Judge:
        pass
    for fn in ("reset_protocol_state", "_check_success", "_eval_predicate",
               "_body_is_released", "_placed", "_pose"):
        setattr(Judge, fn, getattr(type(env), fn))
    judge = Judge()
    judge.sim = NS(model=env.sim.model, data=data)
    for key in ("objects_dict", "robots", "parsed_problem", "obj_body_id", "rp_spec"):
        setattr(judge, key, getattr(env, key))
    groups = []

    def solution():
        for k, i in bodies.items():
            g = goals.get(k, {})
            data.body_xpos[i] = g.get("position", env.rp_spec["objects"][k]["position"])
            mat = np.eye(3)
            if "axis" in g:
                a, b, _ = g["axis_target"]
                if g["axis"] == 0:
                    mat = [[a, -b, 0], [b, a, 0], [0, 0, 1]]
                elif g["axis"] == 2:
                    mat = [[-b, 0, a], [a, 0, b], [0, 1, 0]]
                else:
                    raise ValueError(g["axis"])
            data.body_xmat[i] = np.ravel(mat)
        q.fill(0)
        v.fill(0)
        data.contact = [NS(geom1=s["collision"][k][0], geom2=(g["support"] or [table])[0],
                           dist=0.) for k, g in goals.items()]

    def observe(t):
        data.ncon = len(data.contact)
        data.time = t
        ok = bool(judge._check_success())
        row = dict(t=t, q=q.copy(), v=v.copy(), ok=ok,
                   bodies={k: {"p": data.body_xpos[i].copy(), "m": data.body_xmat[i].copy()}
                           for k, i in bodies.items()},
                   contacts=[[c.geom1, c.geom2, c.dist] for c in data.contact],
                   terms=[bool(judge._eval_predicate(r)) for r in env.parsed_problem["goal_state"]])
        groups[-1]["states"].append(row)
        return ok

    def start(label, cross=True):
        groups.append(dict(label=label, states=[]))
        solution()
        judge.reset_protocol_state()
        if "gate" in s:
            g = s["gate"]
            p = data.body_xpos[bodies[g["object"]]]
            p[:] = [g["plane_x"]-.05, g["center_y"], (g["floor_z"]+g["ceiling_z"])/2]
            assert not observe(0)
            p[0] += .1
            if not cross:
                p[1] += 2*g["half_width"]
            assert not observe(.05)
            solution()

    start("stable placement")
    assert not observe(.1) and not observe(.55) and observe(.6), cfg["id"]
    # The duration must restart even if an invalid sample lasts only one step.
    data.contact.clear()
    assert not observe(.65)
    solution()
    assert not observe(.7) and not observe(1.15) and observe(1.2)
    start("no support")
    data.contact.clear()
    assert not observe(.1) and not observe(.6)
    start("contact with the robot")
    data.contact.append(NS(geom1=s["robot"][0], geom2=s["collision"][first][0], dist=0.))
    assert not observe(.1) and not observe(.6)
    for name, idx, speed in [("linear speed", 0, .025), ("spin", 3, .25)]:
        start(name)
        v[s["vel"][first]+idx] = speed
        assert not observe(.1) and not observe(.6)
    for k, goal in goals.items():
        start("outside target " + k)
        data.body_xpos[bodies[k], 0] += goal["position_tolerance"][0] + .001
        assert not observe(.1) and not observe(.6)
        if goal["support"]:
            start("wrong support " + k)
            data.contact[list(goals).index(k)].geom2 = table
            assert not observe(.1) and not observe(.6)
        if goal.get("axis") is not None:
            start("wrong orientation " + k)
            mat = data.body_xmat[bodies[k]].reshape(3, 3)
            mat[:] = np.array([[0,-1,0],[1,0,0],[0,0,1]]) @ mat
            assert not observe(.1) and not observe(.6)
    for i, j, tol in s["closed"]:
        start("open cabinet")
        q[i] = tol + .01
        assert not observe(.1) and not observe(.6)
        start("cabinet still moving")
        v[j] = s.get("closed_joint_max_velocity", .05)+.01
        assert not observe(.1) and not observe(.6)
    if "gate" in s:
        start("missed gate", cross=False)
        assert not observe(.1) and not observe(.6)
    if "slide_only" in s:
        start("lifted and returned")
        data.body_xpos[bodies[first], 2] = s["slide_only"]["max_center_z"]+.001
        assert not observe(.1)
        solution()
        assert not observe(.15) and not observe(.65)
    for k, g in s.get("protected_objects", {}).items():
        start("displaced then returned " + k)
        data.body_xpos[bodies[k], 0] += g.get("max_displacement_m", .03)+.01
        assert not observe(.1)
        solution()
        assert not observe(.15) and not observe(.65)
    return groups
