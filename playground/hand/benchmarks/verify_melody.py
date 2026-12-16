"""Replay a saved GUI run through the upstream Bench2Dex #79 evaluator.

The input comes from a MuJoCo web adaptation. This is a conformance check on
measured joint positions. It is not a run of Isaac Lab or its benchmark suite.
"""
import json
import sys
from pathlib import Path

from success.custom.task_79_bimanual_piano_melody import check_success


def verify(path):
    run = json.loads(Path(path).read_text())
    assert run["task"] == "79_bimanual_piano_melody"
    assert run["trace"][0]["steps"] == 0
    ctx = {}
    first, step = None, 0
    assert run["key_ids"] == [18, 23, 24, 33, 38, 39]
    for s in run["trace"]:
        for frame in s.get("keys", []):
            step += 1
            keys = {f"joint_{i}_to_1": v for i, v in zip(run["key_ids"], frame, strict=True)}
            states = {"obj_325_piano_1": dict(pose_world=[0, .24, .8172, 0, 0, 0, 1], qpos=keys)}
            result = check_success(states, ctx, {})
            if result and first is None:
                first = step
        assert step == s["steps"]
        if step == 0:
            continue
        assert s["metrics"]["notes"] == [ctx["left_index"], ctx["right_index"]]
        assert s["metrics"]["armed"] == [ctx["left_armed"], ctx["right_armed"]]
    result = run["result"]
    assert result["steps"] == run["trace"][-1]["steps"]
    if result["success"]:
        assert first is not None and result["metrics"]["dwell"] >= 500
        assert result["steps"] - first + 1 == result["metrics"]["dwell"]
    print(json.dumps(dict(task=run["task"], log_samples=len(run["trace"]), evaluator=ctx,
                          first_observed_terminal_step=first, worker_dwell_steps=result["metrics"]["dwell"],
                          total_steps=result["steps"], success=result["success"])))


if __name__ == "__main__":
    verify(sys.argv[1])
