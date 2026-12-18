"""Export RoboPianist 1.0.10 debug scenes, score targets and native parity trials."""
import hashlib
import sys
import types

import mujoco as mj
import numpy as np

# Headless export needs neither a sound device nor a soundfont library.
for package in ("fluidsynth", "pyaudio"):
    sys.modules[package] = types.ModuleType(package)

import robopianist
from dm_control import composer
from robopianist import music, suite
from robopianist.models.hands import HandSide
from robopianist.suite.tasks import piano_with_one_shadow_hand as one
from robopianist.wrappers.evaluation import MidiEvaluationWrapper

from export import CHECKS, OUT, dump, meshes, save, visuals

BASE = "robopianist-"
TASKS = {
    "twinkle": "TwinkleTwinkleLittleStar",
    "c-major": "CMajorScaleOneHand",
    "c-major-duet": "CMajorScaleTwoHands",
    "d-major": "DMajorScaleOneHand",
    "d-major-duet": "DMajorScaleTwoHands",
    "chords": "CMajorChordProgressionTwoHands",
    "twinkle-rousseau": "TwinkleTwinkleRousseau",
    "nocturne": "NocturneRousseau",
    "twinkle-left": "left",
    "twinkle-right": "right",
}


def create(name):
    if name not in ("left", "right"):
        native = "RoboPianist-debug-" + name + "-v0"
        assert native in suite.DEBUG
        return native, suite.load(native, seed=0), "dual"
    # Match the one-handed OXS probes. Colour feedback in this release uses
    # two hands even for a single-hand scene. The note stream stays unchanged.
    native = "PianoWithOneShadowHand-" + name + "-TwinkleTwinkleRousseau"
    side = HandSide.LEFT if name == "left" else HandSide.RIGHT
    task = one.PianoWithOneShadowHand(midi=music.load("TwinkleTwinkleRousseau"),
                                       hand_side=side, disable_colorization=True)
    return native, composer.Environment(task=task, random_state=0,
                                        strip_singleton_obs_buffer_dim=True), name


def hand(m, side):
    prefix = side + "h_shadow_hand/"
    base = prefix + side + "h_"
    ix = [i for i in range(m.nu) if m.actuator(i).name.startswith(prefix)]
    assert len(ix) == 22
    assert np.all(np.diff(ix) == 1)
    order = [m.actuator(i).name.removeprefix(base+"A_").removeprefix(prefix) for i in ix]
    assert order == ["WRJ2","WRJ1","THJ5","THJ4","THJ3","THJ2","THJ1",
                     "FFJ4","FFJ3","FFJ0","MFJ4","MFJ3","MFJ0","RFJ4","RFJ3",
                     "RFJ0","LFJ5","LFJ4","LFJ3","LFJ0","forearm_tx","forearm_ty"]
    return dict(side=side, start=ix[0], order=order, palm=m.body(base+"palm").id,
                wrist=m.body(base+"wrist").id,
                tips=[m.body(base+v+"distal").id for v in ("th","ff","mf","rf","lf")])


def check(env, tag):
    # These trajectories check control order, releases, sustain and end-of-song
    # scores. They never target a note via direct key actuation.
    wrapped = MidiEvaluationWrapper(env)
    wrapped.reset()
    d, m = env.physics.data.ptr, env.physics.model.ptr
    size = len(env.task._notes)
    keys, pedal, comparison, controls = [], [], [], []
    for i in range(size):
        u = np.zeros(m.nu+1)
        for j in range(m.nu // 22):
            p = 22*j
            u[p+1] = .24
            u[p+8] = .86 if 2 <= (i+j*7) % 13 < 9 else 0
            u[p+9] = .12 if u[p+8] else 0
            u[p+20] = -.015*j
        u[-1] = (i // 17) % 2
        step = wrapped.step(u)
        np.testing.assert_allclose(d.ctrl, u[:-1], atol=1e-12)
        assert step.last() == (i+1 == size), (tag, i, size)
        controls.append(u.tolist())
        keys.append(np.flatnonzero(env.task.piano.activation).tolist())
        pedal.append(int(env.task.piano.sustain_activation[0]))
        if i < 9 or i == size-1:
            comparison.append([i, d.qpos.copy(), d.qvel.copy()])
    scores = wrapped.get_musical_metrics()
    assert any(keys), tag
    dump(CHECKS / (BASE+tag+".json.gz"),
         dict(controls=controls, keys=keys, sustain=pedal, poses=comparison, scores=scores))
    print(tag, size, sorted(set(v for row in keys for v in row)), scores["f1"], flush=True)


def export():
    assert mj.__version__ == "3.17.0" and robopianist.__version__ == "1.0.10"
    common = {}
    index = {}
    for tag, name in TASKS.items():
        native, env, model = create(name)
        env.reset()
        m, d, task = env.physics.model.ptr, env.physics.data.ptr, env.task
        assert np.isclose(task.control_timestep, .05) and np.isclose(m.opt.timestep, .005)
        assert m.opt.integrator == mj.mjtIntegrator.mjINT_EULER
        assert m.nu in (22, 44) and env.action_spec().shape == (m.nu+1,)
        for i in range(88):
            assert m.joint(i).name.endswith("_joint_"+str(i))
            assert m.jnt_qposadr[i] == i and m.jnt_bodyid[i] == 3+i
        signature = hashlib.sha256(b"".join(x.tobytes() for x in (
            d.qpos, d.qvel, d.ctrl, d.qacc_warmstart, m.body_mass, m.body_pos, m.body_quat,
            m.jnt_range, m.geom_pos, m.geom_quat, m.geom_size, m.geom_friction, m.mesh_vert,
            m.dof_damping, m.actuator_ctrlrange, m.actuator_gainprm, m.actuator_biasprm))).hexdigest()
        if model not in common:
            hands = [hand(m, s) for s in ("l", "r") if model == "dual" or model.startswith(s)]
            cfg = dict(family="recital", suite="robopianist", frames=10,
                       seed=0, hands=hands, geoms=visuals(m, "recital"),
                       keyY=d.xpos[3:91,1].tolist(), keyRanges=m.jnt_range[:88].copy(),
                       source_version=robopianist.__version__)
            assert len(hands)*22 == m.nu
            save(BASE+model, m, d, cfg)
            common[model] = signature
        assert signature == common[model], (tag, model)
        # Keep only per-step targets used by the benchmark. No MIDI, audio
        # files, recordings, or external repertoire data are bundled.
        notes = [sorted(int(n.key) for n in frame) for frame in task._notes]
        sustain = list(map(int, task._sustains))
        index[tag] = dict(id=tag, native=native, config=model, notes=notes, sustain=sustain)
        check(env, tag)
        env.close()
    dump(OUT / "recital-visuals.json.gz", meshes["recital"])
    dump(OUT / "robopianist-scores.json.gz", index)


if __name__ == "__main__":
    export()
