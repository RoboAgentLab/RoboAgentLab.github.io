# RoboUI browser checks

## robosuite 1.5.2 on Panda

Use the upstream checkout at `5ce6643`, MuJoCo 3.9.0, NumPy and Pillow in an isolated Python environment. Run these commands from the repository root. All generated traces stay outside the site.

```sh
qa=$(mktemp -d)
export PYTHONPATH="$PWD/scripts:$PYTHONPATH"
python scripts/export_roboui_robosuite.py --snapshots "$qa/models" --traces "$qa/traces" --out "$qa/packed"
python scripts/roboui_qa/robosuite_checks.py --traces "$qa/traces"
node scripts/check_roboui_robosuite.mjs "$qa/traces"
```

The Node check runs the committed browser packs against continuous controller traces and separate positive and negative fixtures. The fixtures set poses to test boundary conditions. They never count as successful rollouts.

Build the site in the usual site environment. Serve a separate test directory on loopback and open [the browser check](http://127.0.0.1:18747/browser_trials.html).

```sh
python scripts/build.py
mkdir "$qa/web"
ln -s "$PWD/_build/site/blog/roboui/play" "$qa/web/play"
cp scripts/roboui_qa/browser_trials.html scripts/roboui_qa/robosuite_waypoints.json "$qa/web/"
python -m http.server 18747 --bind 127.0.0.1 --directory "$qa/web"
```

The page exercises translation, rotation, grip, both cameras, reset and an empty submission. It then sends fixed actions to the sandbox over the production message channel. These are deterministic practice trials at the exported reset. No model or autonomous agent produces the actions.

Use **Download native commands** to save the results. The playground's **Export JSON** also works for an individual attempt. Back in the robosuite environment, run

```sh
PYTHONPATH="$PWD/scripts:$PYTHONPATH" python scripts/roboui_qa/robosuite_checks.py --replay ~/Downloads/robosuite-trials.json
```

The replay feeds each native 7D control to a fresh upstream environment in the same order. It checks the step count, records the first hit, compares final success to the browser score and exits with a failure on disagreement. Contact trajectories can diverge across platforms. Practice allows extended episodes with `ignore_done=True`. In particular, the full four-object sorting example exceeds 1,000 control steps. Practice scores should not be reported as benchmark results.
