// Shared by both sandboxed engines. Live edits use the same private port as
// actions but must not wait behind the action they are intended to change.
let activeTimeline = null;
function timedControl(msg) {
  if (!activeTimeline || msg.version !== version) return;
  activeTimeline.control(msg.change);
}
async function runTimed(action, arm) {
  if (activePanel !== 'timed' || activeTimeline) throw Error('Open Timed Waypoints first.');
  const driver = timelineDriver(arm);
  const plan = timedPath(action.rows, position(arm).map(x => x * 1000), driver.dt, driver.gripper);
  const speed = [0.25, 0.5, 1].includes(action.speed) ? action.speed : 1;
  let paused = false, stopped = false, accumulator = 0, lastPaint = -Infinity, previous = performance.now();
  let warning = '', dirty = true;
  const record = { type: 'timed', arm: sides[arm], initial: action.rows, speed, dt: driver.dt,
    edits: plan.edits, controls: [], actions: [] };
  const complete = () => stopped || plan.done || driver.ended();
  const state = () => ({
    index: plan.index, fraction: plan.progress, elapsed: plan.time, paused, rows: plan.plan,
    xyz: position(arm), warning, steps: plan.steps
  });
  function sample() {
    if (paused || complete()) return;
    const point = plan.tick();
    driver.write(point, record);
    if (point.first || point.end) dirty = true;
    if (point.end) latestPath.push({step:stats.moves, arms:{[sides[arm]]:position(arm)}});
  }
  activeTimeline = {
    // The dual-arm workcell advances continuously in its native 500 Hz loop.
    beforeStep() {
      if (!driver.continuous || paused || complete()) return;
      accumulator += speed;
      if (accumulator >= 1) { accumulator--; sample(); }
    },
    control(change) {
      warning = '';
      try {
        if (change.kind === 'edit') plan.edit(change.index, change.row);
        else if (['pause', 'resume', 'stop'].includes(change.kind)) {
          paused = change.kind === 'pause';
          stopped = change.kind === 'stop';
          previous = performance.now();
          record.controls.push({ step:plan.steps, kind:change.kind });
        } else throw Error('Unknown timeline command.');
      } catch (e) { warning = e.message; }
      dirty = true;
    }
  };
  try {
    while (!complete()) {
      const now = await new Promise(requestAnimationFrame);
      if (driver.continuous) {
        driver.catchUp(paused ? 0 : now - previous, complete);
      } else if (!paused) {
        accumulator += Math.max(0, Math.min(100, now - previous)) * speed / (driver.dt * 1000);
        const deadline = performance.now() + 24;
        while (accumulator >= 1 && !complete() && performance.now() < deadline) {
          accumulator--;
          sample();
        }
      }
      previous = now;
      if (!complete() && (dirty || now - lastPaint >= (paused ? 1000 : 100))) {
        driver.sync();
        send({kind:'motion', rgb:capture('head').rgb, wrist:capture(sides[arm]).rgb, timeline:state()});
        lastPaint = now; warning = ''; dirty = false;
      }
    }
  } finally {
    activeTimeline = null;
    Object.assign(record, {steps:plan.steps, rows:plan.plan, stopped, completed:plan.index});
    action.outcome={stopped, completed:plan.index, elapsed:plan.time};
    (stats.inputs ??= []).push(record);
    driver.finish(plan, stopped);
  }
}
