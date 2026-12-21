// Controller regression, separate from the interactive Skydive evaluation.
import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';
import {mj, pack, manifest, load} from './wasm.mjs';
import {installModel} from '../../playground/mujoco/physics.mjs';
import {timedPath, timedServo} from '../../playground/timeline.mjs';

const engines = {'runtime-370': await load('3.7.0'), 'runtime-390': await load('3.9.0'), 'runtime-3170': await load('3.17.0'), 'runtime-410': await load('4.1.0')};
function simulation(task) {
  const common = new Map(pack(task.family));
  for (const key of task.assets ?? []) for (const [name, bytes] of pack(key)) common.set(name, bytes);
  return installModel(engines[task.runtime] || mj, common, pack(task.id));
}

const start=[12,-1,400];
for (const invalid of [[],[[1,2,3,NaN,'Pass']],[[1,2,3,0,'Pass']],[[1,2,3,0.2,'Invalid']]]) {
  assert.throws(()=>timedPath(invalid,start,0.05));
}
assert.throws(()=>timedPath([[12,-1,400,0.2,'Open']],start,0.05,false));
const segment=timedPath([[10,20,390,.2,'Pass'],[10,30,300,.2,'Stop']],start,.05);
assert.throws(()=>segment.edit(0,[11,11,399,.2,'Pass']));
while(!segment.done)segment.tick();
assert.throws(()=>segment.tick());

const lift=simulation(manifest.tasks.find(t=>t.id==='suite-lift'));
const trials=[];
for (const mode of ['queued','miss','live-edit']) {
  lift.reset();
  const rows=[[-85,-1,1024,.3,'Open'],[-12,6,1005,.6,'Pass'],[9,7,913,.6,'Pass'],
    [9,mode==='queued'?7:82,822,.7,'Close'],[9,7,965,1.1,'Stop']];
  const plan=timedPath(rows,lift.tcp().map(v=>v*1000),lift.m.opt.timestep*lift.cfg.steps);
  const drive=timedServo(lift,lift.gripCommand), actions=[];
  while(!plan.done) {
    if(mode==='live-edit'&&plan.steps===16)plan.edit(3,[9,7,822,.7,'Close']);
    actions.push(drive(plan.tick()).action);
  }
  trials.push({mode,task:lift.cfg.id,native:lift.cfg.native,seed:lift.cfg.seed,score:lift.evaluate().success?100:0,
    environmentSteps:plan.steps,inputs:[{rows,edits:plan.edits,steps:plan.steps,actions}]});
}
lift.dispose();
console.log('Controller fixtures',trials.map(t=>[t.mode,t.score,t.environmentSteps]));
assert.deepEqual(trials.map(t=>t.score),[100,0,100]);
assert.deepEqual(trials[0].inputs[0].actions,trials[2].inputs[0].actions);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(trials));

const byFamily={},issues=[];
const prefixes = (process.env.ROBOUI_QA_PREFIXES || '').split(',').filter(Boolean);
const tasks = manifest.tasks.filter(task => !prefixes.length || prefixes.some(p => task.id.startsWith(p + '-')));
for (const prefix of prefixes) assert.ok(tasks.some(t => t.id.startsWith(prefix + '-')), 'Unknown task prefix ' + prefix);
for (const task of tasks) {
  let sim;
  try {
    sim=simulation(task);
    const {cfg,d,m}=sim;
    sim.reset();
    if(cfg.family==='aloha'){
      for(const i of [0,1]){
        sim.reset();
        const start=sim.center(i).map(v=>1000*v),t0=d.time,other=7*(1-i);
        const hold=sim.last.slice(other,other+7);
        const path=timedPath([[start[0],start[1],start[2]+10,.2,'Open']],start,m.opt.timestep*cfg.steps);
        while(!path.done&&!sim.firstHit&&!sim.horizon){
          const {xyz,opening}=path.tick();
          sim.step(sim.plan([{i,xyz,opening}]).at(1));
          assert.deepEqual(sim.last.slice(other,other+7),hold);
        }
        assert(path.done&&path.steps>0&&d.time>t0);
        assert(sim.last.every(Number.isFinite)&&sim.center(i).every(Number.isFinite));
        assert(sim.gripTarget(i)>.95);
        assert.equal(typeof sim.evaluate().success,'boolean');
      }
      byFamily[cfg.family]=(byFamily[cfg.family]||0)+1;
      continue;
    }
    const initial=['lib','geomotion','suite','zoo','compo','nexus'].includes(cfg.family)?sim.gripCommand:
      ['desk','og'].includes(cfg.family)?sim.opening():cfg.hasGrip?Number(sim.opening()>.5):0;
    const drive=timedServo(sim,initial);
    const p=sim.tcp().map(v=>v*1000);
    const startTime=d.time;
    const path=timedPath([[p[0]-2,p[1]+3,p[2]+5,.1,'Pass'],[...p,.12,cfg.hasGrip?'Open':'Stop']],
      p,m.opt.timestep*cfg.steps,cfg.hasGrip);
    while (!path.done&&!sim.firstHit&&!sim.out) {
      const {action}=drive(path.tick());
      assert.ok(action.length && action.every(Number.isFinite));
    }
    assert.ok(path.steps>0&&d.time>startTime&&sim.tcp().every(Number.isFinite));
    assert.equal(typeof sim.evaluate().success,'boolean');
    byFamily[cfg.family]=(byFamily[cfg.family]||0)+1;
  } catch(e) {
    issues.push({task:task.id,error:String(e)});
    if(issues.length<8)console.error(task.id,e.stack.slice(0,300));
  } finally {sim?.dispose()}
}
console.log(JSON.stringify({byFamily,issues:issues.length,total:tasks.length}));
assert.equal(issues.length,0);
