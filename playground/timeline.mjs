// A time-parameterized TCP reference. Coordinates are world millimetres.
// The only feedback used here is the arm state. Goal tests stay in the driver.
function timedPath(rows, start, dt, gripper = true) {
  const check = row => {
    if (!Array.isArray(row) || row.length !== 5 ||
        !row.slice(0, 4).every(Number.isFinite) || row.slice(0, 3).some(v => Math.abs(v) > 4000) ||
        row[3] < 0.1 || row[3] > 8 ||
        !['Stop', 'Pass', ...(gripper ? ['Open', 'Close'] : [])].includes(row[4])) {
      throw Error('Check XYZ in mm, time (0.1 to 8 s) and the end action.');
    }
    return row.slice();
  };
  if (!Array.isArray(rows) || !rows.length || rows.length > 24 || !(dt > 0)) {
    throw Error('Use 1 to 24 waypoints.');
  }
  const plan = rows.map(check), edits = [];
  let index = 0, steps = 0, anchor = start.slice(), velocity = [0, 0, 0], active;
  const ticks = seconds => Math.max(1, Math.round(seconds / dt));
  function begin() {
    const row = plan[index], next = plan[index + 1], end = row[4];
    const delta = anchor.map((v, i) => row[i] - v);
    const move = ticks(row[3]), span = move * dt;
    const dwell = end === 'Pass' ? 0 : ticks(end === 'Stop' ? 0.3 : 0.6);
    // Carry a bounded velocity across a monotone pass. Once started, a
    // segment does not change when an operator edits a later waypoint.
    const exit = delta.map((d, i) => {
      if (end !== 'Pass' || !next) return 0;
      const a = d / span, b = (next[i] - row[i]) / (ticks(next[3]) * dt);
      return a * b > 0 ? Math.max(-350, Math.min(350, 2 * a * b / (a + b))) : 0;
    });
    active = { row, move, span, exit, end, delta, total: move + dwell, frame: 0 };
  }
  begin();
  return {
    get done() { return index >= plan.length; },
    get index() { return index; },
    get steps() { return steps; },
    get time() { return steps * dt; },
    get progress() { return this.done ? 1 : active.frame / active.total; },
    plan, edits,
    edit(i, row) {
      if (!Number.isInteger(i) || i <= index || i >= plan.length) throw Error('That waypoint is locked.');
      plan[i] = check(row);
      edits.push({ step: steps, index: i, row: plan[i] });
    },
    tick() {
      if (this.done) throw Error('The plan has finished.');
      const { row, move, span, exit, delta, end, total } = active;
      const k = ++active.frame, t = Math.min(1, k / move), segment = index;
      const u = t ** 3 * (10 + t * (-15 + 6 * t));
      const v = t + t ** 3 * (-6 + t * (8 - 3 * t));
      const w = t ** 3 * (-4 + t * (7 - 3 * t));
      const xyz = anchor.map((x, i) => (x + u * delta[i] + (v * velocity[i] + w * exit[i]) * span) / 1000);
      const opening = k > move && (end === 'Open' || end === 'Close') ? Number(end === 'Open') : undefined;
      steps++;
      if (k === total) {
        anchor = row.slice(0, 3);
        velocity = exit;
        if (++index < plan.length) begin();
      }
      return { xyz, opening, segment, first: k === 1, end: k === total };
    }
  };
}

// Match each family's existing command units, coordinate conventions and
// gripper sign. One call produces exactly one native control step.
function timedServo(sim, initialOpening) {
  const { cfg, d } = sim, family = cfg.family;
  const yaw = family === 'og' ? sim.yaw() : null;
  const unit = x => Math.max(-1, Math.min(1, x));
  const atStart = sim.tcp();
  const bias = family === 'mw' ? atStart.map((v, i) => d.mocap_pos[i] - v) : null;
  let width = initialOpening;
  return function drive({ xyz, opening }) {
    if (cfg.hasGrip && opening !== undefined) width = opening;
    const tcp = sim.tcp();
    const delta = (scale, at = tcp) => xyz.map((x, i) => unit((x - at[i]) / (scale[i] ?? scale)));
    let action;
    switch (family) {
      case 'fruit':
        action = sim.plan(xyz, [0, 0, 0], width).action();
        break;
      case 'contact4':
        action = sim.streamed(xyz, width);
        break;
      case 'suite': case 'lib': case 'geomotion': case 'zoo': case 'compo':
        action = [...delta(cfg.scale), 0, 0, 0, Math.abs(sim.gripCommand - width) < 0.0625 ? 0 : Math.sign(sim.gripCommand - width)];
        break;
      case 'robopal':
      case 'lowcost':
        action = sim.action(xyz, width);
        break;
      case 'og':
        action = sim.action(xyz, yaw, width);
        break;
      case 'desk':
        action = [...delta(cfg.scale), 0, 2 * width - 1];
        break;
      case 'hil':
        action = [...delta(cfg.scale, d.mocap_pos).map(Math.fround), Math.fround(1 + unit(sim.gripCommand - width))];
        break;
      case 'nexus': {
        // The SO-101 accepts bounded joint targets. Use the first incremental
        // sample of the native IK plan to preserve its velocity limits.
        action = sim.plan({ xyz, opening: width })[0];
        break;
      }
      case 'mw':
        action = [...delta(cfg.scale, bias.map((v, i) => d.mocap_pos[i] - v)), width === 0 ? 1 : width === 1 ? -1 : unit((sim.opening() - width) * 4)];
        break;
      case 'fetch': case 'franka':
        action = delta(0.05);
        if (family === 'fetch' || cfg.hasGrip) action.push(!cfg.hasGrip ? 0 :
          width === 0 ? -1 : width === 1 ? 1 : (width - sim.opening()) * (family === 'fetch' ? 0.05 : 0.4));
        break;
      default: throw Error('No timed controller for this arm.');
    }
    sim.step(action);
    return { action, width };
  };
}
export { timedPath, timedServo };
