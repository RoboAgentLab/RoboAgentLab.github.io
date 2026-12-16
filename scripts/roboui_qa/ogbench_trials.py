"""Development-only OGBench controller traces. No policies are shipped."""
import numpy as np


def trial(env):
    sim = env.unwrapped
    d = sim._data
    traj = []
    done = False

    def tip():
        return d.site_xpos[sim._pinch_site_id].copy()

    def yaw():
        r = d.site_xmat[sim._pinch_site_id]
        return np.arctan2(r[3], r[0])

    def buttons():
        return getattr(sim, "_cur_button_states", np.zeros(0, dtype=int)).copy()

    def obj(i):
        return d.joint(f"object_joint_{i}").qpos[:3].copy()

    def goal(i):
        return d.mocap_pos[sim._cube_target_mocap_ids[i]].copy()

    def move(p, grip, theta=None, n=35, tol=.004):
        nonlocal done
        if done:
            return
        for j in range(n):
            delta = (np.asarray(p) - tip()) / .05
            a = 0 if theta is None else ((theta - yaw() + np.pi) % (2 * np.pi) - np.pi) / .3
            action = np.clip(np.r_[delta, a, grip - np.clip(d.qpos[6] / .8, 0, 1)], -1, 1)
            _, _, accepted, tr, _ = env.step(action)
            done = accepted or tr
            traj.append(dict(action=action, xyz=tip(), q=d.qpos.copy(), v=d.qvel.copy(), buttons=buttons(),
                             goal=p, theta=theta, grip=grip,
                             ok=bool(sim._success), accepted=bool(accepted)))
            if done or (j > 0 and np.max(np.abs(p - tip())) < tol and abs(a) < .05):
                return

    def push(i):
        x, y, _ = d.geom_xpos[sim._button_geom_ids_list[i][0]]
        move([x, y, .186], 1, 1.57, tol=.005)
        move([x, y, .089], 1, 1.57, n=8)
        move([x, y, .182], 1, 1.57, tol=.006)

    def toggle():
        # Lights Out, solved offline over GF(2). Each press is a real reach,
        # depression and retraction with the original gripper.
        w, h = sim._num_cols, sim._num_rows
        n = w * h
        a = np.zeros((n, n + 1), dtype=int)
        a[:, -1] = sim._cur_button_states ^ sim._target_button_states
        for i in range(n):
            for j in range(n):
                if abs(i // w - j // w) + abs(i % w - j % w) <= 1:
                    a[i, j] = 1
        row = 0
        piv = {}
        for i in range(n):
            match = next((j for j in range(row, n) if a[j, i]), None)
            if match is None:
                continue
            a[[row, match]] = a[[match, row]]
            for j in range(n):
                if j != row and a[j, i]:
                    a[j] ^= a[row]
            piv[i] = row
            row += 1
        path = [i for i, j in piv.items() if a[j, -1]]
        path.sort(key=lambda i: (i // w, -(i % w) if i // w % 2 == 0 else i % w))
        for i in path:
            push(i)

    def pick(i, target):
        x, y, z = obj(i)
        u, v, w = target
        r = d.body(f"object_{i}").xmat
        angle = yaw() + (np.arctan2(r[3], r[0]) - yaw() + np.pi/4) % (np.pi/2) - np.pi/4
        # Two adjacent stacks need a side approach clear of the next stack.
        if sim._num_cubes == 4 and sim.cur_task_id == 3 and i == 0:
            angle = (angle + np.pi/4) % (np.pi/2) - np.pi/4
        height = max(.16, z + .08, w + .08)
        move([x, y, max(.18, height)], 0, angle)
        move([x, y, z], 0, angle, n=14)
        move([x, y, z], 1, angle, n=9, tol=0)
        move([x, y, height], 1, angle, n=15)
        move([u, v, height], 1, angle)
        move([u, v, w+.003], 1, angle, n=18)
        move([u, v, w+.003], 0, angle, n=7, tol=0)
        move([u, v, max(.18, height)], 0, angle, n=16)

    def handle(name, dest):
        theta = 1.57 if name == "window" else 0
        p = d.site(name+"_handle_center").xpos.copy()
        q = p.copy()
        q[int(name == "drawer")] = dest
        high = .32 if name == "window" else .209
        if name == "drawer" and tip()[1] > .1:
            move([.38, 0, .305], 0, 0, n=25)
        move([p[0], p[1], high], 0, theta, n=34)
        move(p, 0, theta, n=15)
        move(q, 0, theta, n=23)
        move([q[0], q[1], high], 0, theta, n=18)
        if name == "window":
            move([.38, 0, .305], 0, 1.57, n=25)

    def button(i):
        x, y = d.site("btntop_"+str(i)).xpos[:2].copy()
        move([x, y, .228], 1, 1.57, 31)
        move([x, y, .08], 1, 1.57, n=9)
        move([x, y, .238], 1, 1.57, n=17)

    def furnish(j):
        if j in (2, 3, 5):
            move([.415, .017, .31], 0, 1.57, n=20)
            button(1)
        if j in (1, 2, 3, 5):
            handle("window", .486 if j in (1, 5) else .286)
        if j in (2, 5):
            button(1)
        if j in (2, 4, 5):
            button(0)
        if j == 3:
            pick(0, goal(0))
        handle("drawer", -.24 if j == 2 else -.08)
        if j in (4, 5):
            move([.4, .009, .24], 0, 1.57)
            x, y, z = obj(0)
            r = d.body("object_0").xmat
            angle = yaw() + (np.arctan2(r[3], r[0]) - yaw() + np.pi/4) % (np.pi/2) - np.pi/4
            move([x, y, .185], 0, angle)
            move([x, y, z], 0, angle, n=14)
            move([x, y, z], 1, angle, n=10, tol=0)
            move([x, y, .22], 1, angle, n=21)
            move([.33, -.193, .22], 1, angle, n=28)
            move([.33, -.193, .084], 1, angle, n=15)
            move([.33, -.193, .093], 0, angle, n=7, tol=0)
            move([.33, -.193, .23], 0, angle, n=17)
            handle("drawer", -.24)
        if j in (2, 5):
            button(0)

    if hasattr(sim, "_num_rows"):
        toggle()
    elif hasattr(sim, "_target_drawer_pos"):
        furnish(sim.cur_task_id)
    else:
        cubes = range(sim._num_cubes)
        for _ in range(2*sim._num_cubes+2):
            if done:
                break
            remaining = [i for i in cubes if np.linalg.norm(obj(i)-goal(i)) > .04]
            if not remaining:
                move(tip(), 0)
                break
            remaining.sort(key=lambda i: goal(i)[2])
            def blocked(p, index):
                return any(j!=index and np.linalg.norm(obj(j)[:2]-p[:2])<.048 and
                           obj(j)[2] > p[2]-.022 for j in cubes)
            free = [i for i in remaining if not blocked(goal(i),i) and not blocked(obj(i),i)]
            if free:
                i = free[0]
                pick(i, goal(i))
            else:
                i = next((i for i in remaining if not blocked(obj(i),i)), remaining[0])
                destinations = [np.array([x,y,.02]) for x in (.30,.425,.55) for y in (-.26,0,.26)]
                p = max(destinations, key=lambda t: min(np.linalg.norm(t[:2]-q[:2]) for j in cubes
                                                        for q in [obj(j),goal(j)]))
                pick(i, p)
    return traj
