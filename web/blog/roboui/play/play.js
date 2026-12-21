import catalog from './catalog.js?v=25';
import {controls} from './controls.js?v=5';

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const zh=/^zh(?:-|$)/i.test(query.get('lang')||'');
const tr=(en,cn)=>zh?cn:en, lang=zh?'zh':'en';
const isNative=id=>id.startsWith('rp-');
const groupNames={
  native:tr('Native controls','原生操控'),step:tr('Motion & queues','点动与队列'),
  target:tr('3D targets','三维目标'),pixel:tr('Image targets','图像选点'),
  skill:tr('Skills','技能'),position:tr('Position targets','位置目标')
};
const phases={loading:tr('Loading','加载中'),live:tr('Live','运行中'),moving:tr('Moving','执行中'),
  done:tr('Finished','已结束'),error:tr('Stopped','已停止')};
const list=(el,items)=>{
  el.replaceChildren();
  for(const [group,options] of Object.entries(items)){
    const g=document.createElement('optgroup');
    g.label=group;
    for(const [k,v] of options)g.append(new Option(v,k));
    el.append(g);
  }
};
const findPanel=id=>controls.find(p=>p.id===id);
const wanted=query.get('ui')||query.get('gui');
let ui=findPanel(wanted)?.id||'rp-xyz', hand=query.get('arm')==='right'?'right':'left';
let selected=query.get('task')?.replace(/^rp-/,'')||'lift';
const tasks=catalog.tasks.map(t=>({...t,title:t[lang],goal:t.objective?.[lang]}));
const taskIndex=new Map(tasks.map(t=>[t.id,t]));
const taskOpt=k=>taskIndex.get(k);
const packaged=k=>!!taskOpt(k)?.native;
const single=k=>packaged(k)&&taskOpt(k)?.arms!==2;
const suiteOf=k=>taskOpt(k)?.variant||taskOpt(k)?.family||'rp';
const suites={rp:['robo-panda','lift'],mw:['Meta-World','mw-reach'],
  lowcost:['Gym Low Cost Robot','lowcost-reach'],
  robopal:['RoboPal','robopal-pick'],
  fruit:['Fruit Gym','fruit-stem'],
  aloha:['ALOHA Sim','aloha-laptop'],
  geomotion:['LIBERO-GeoMotion','geo-00'],
  contact4:['Contact Harness','contact4-stack'],
  fetch:['Fetch','fetch-reach'],franka:['Panda MuJoCo Gym','franka-pick-place'],desk:['RoboDesk','desk-push-blue'],
  og:['OGBench','og-cube-single-1'],lib:['LIBERO','lib-spatial-01'],suite:['robosuite','suite-lift'],
  compo:['CompoSuite','compo-panda-box-none-push'],zoo:['robosuite Task Zoo','zoo-tool'],hil:['gym-hil','hil-pick'],nexus:['SO101-Nexus','nexus-touch']};
// A new collection can share the controller and assets without inheriting
// the original task list, goal, reset or suite name.
for(const t of tasks)if(t.variant&&!Object.hasOwn(suites,t.variant))suites[t.variant]=[t.suite,t.id];
if(!taskIndex.has(selected))selected='lift';
if(packaged(selected)&&isNative(ui))ui='sky';
let engine, surface, enginePort, panelPort, lastPacket, status, latest;
let holding=false, loading=true, failure=false, ended=false, historyOfPanels=[], spinTimer,toastTimer;
let requestId=0, watchdog, attemptStart=ui, startArm=hand;
const resultKey='ral-roboui-history-v1';
let log=[],savedHere=true;
// Other tabs may have finished trials while this simulation was running.
function readAttempts(){
  if(!savedHere)return;
  try{
    const saved=JSON.parse(localStorage.getItem(resultKey)||'[]');
    if(Array.isArray(saved))log=saved.filter(r=>r?.task&&findPanel(r.start)&&Number.isFinite(r.score)).slice(-5000);
  }catch{}
}
const caseURL=(task=selected,method=ui,arm=hand,language=lang)=>{
  const href=new URL('./',location.href);
  href.search=new URLSearchParams({task,ui:method,...(single(task)?{}:{arm}),lang:language});
  return href.href;
};
// Carry over the interaction style, never the arm's pose, grasp or score.
// Picking a target in Hands only previews a wrist position, even for skill panels.
const wristByPanel={
  'rp-xyz':'jog','rp-drag':'drag',sky:'jog',touch:'jog',
  gumi:'keys',nebius:'keys',roboclock:'keys',bigym:'drag',
  via:'gizmo',rss:'gizmo',yam:'gizmo',ui:'path',arc:'path',urai:'path',timed:'path',
  tidy:'point',butler:'point',moss:'point',rpent:'pose',insp:'pose',strands:'sliders'
};
function linkHands(){
  const wrist=wristByPanel[ui]||'jog';
  $('hands').href='../hand/?'+new URLSearchParams({robot:'revo',task:'lift',wrist,mode:'touch',view:'both',lang});
}
function applyLocale(){
  document.documentElement.lang=tr('en','zh-CN');
  linkHands();
  if(zh){
    document.querySelectorAll('[data-zh]').forEach(el=>el.textContent=el.dataset.zh);
    $('language').textContent='EN';$('back').href='../?lang=zh';
    $('language').title='Switch to English';
    $('find-task').title='查找任务';$('inspect').title='预览 Skydive 提示词';$('more').title='结果与选项';
    $('back').title='返回文章';
  }
  for(const id of ['more','inspect','back','language','find-task'])$(id).setAttribute('aria-label',$(id).title);
  $('reset').setAttribute('aria-label',tr('Reset','重置'));
  for(const [id,[name]] of Object.entries(suites))$('suite').append(new Option(name,id));
  refreshTasks();
}
function refreshPanels(){
  const choices=Object.fromEntries(Object.entries(groupNames).filter(([g])=>g!=='native'||!packaged(selected)).map(([g,label])=>[
    label,controls.filter(c=>c.family===g).map(c=>[c.id,c.name])
  ]));
  list($('panel'),choices);
  $('panel').value=ui;
  $('side').value=hand;
}
function taskNumber(t){
  return t.ordinal?String(t.ordinal).padStart(t.variant==='lx'?4:3,'0'):'';
}
// The native select remains available for browsing one suite. Build the
// cross-suite search only on demand, without loading a second simulator.
let library;
function findTask(){
  if(holding||loading)return;
  const current=suiteOf(selected);
  const normalize=x=>x.toLowerCase().replace(/[-_.:/\s]+/g,' ').trim();
  library??=tasks.map(t=>{
    const suite=suiteOf(t.id), name=suites[suite][0];
    const key=normalize([t.id,t.native,name,t.subset,taskNumber(t),t.en,t.zh,t.robot,
      t.objective?.en,t.objective?.zh].filter(Boolean).join(' '));
    return {t,suite,name,key};
  });
  openDialog('RoboUI',tr('Find a task','查找任务'));
  const line=document.createElement('div'),field=document.createElement('input');
  const scope=document.createElement('select');
  const box=document.createElement('div'),info=document.createElement('div');
  line.className='task-query';
  field.type='search';
  field.placeholder=tr('Name, ID or goal','名称、编号或目标');
  field.setAttribute('aria-label',field.placeholder);
  field.autocomplete='off';field.spellcheck=false;
  scope.setAttribute('aria-label',tr('Filter by suite','选择任务集'));
  scope.add(new Option(tr('All suites','全部环境'),''));
  for(const [id,[label]] of Object.entries(suites))scope.add(new Option(label,id));
  line.append(field,scope);
  box.className='task-results';
  info.className='task-summary';info.setAttribute('role','status');
  $('body').append(line,info,box);
  let matches=[],visible=0;
  function choose(id){
    if(id===selected){closeDialog();return}
    confirmChange('start',id);
  }
  function page(){
    const first=visible,stop=Math.min(matches.length,visible+50);
    const prev=box.querySelector('.more-tasks');
    prev?.remove();
    const frag=document.createDocumentFragment();
    for(;visible<stop;visible++){
      const {t,name}=matches[visible];
      const item=document.createElement('button'),hint=document.createElement('small');
      const title=document.createElement('span');
      item.className='task-match';
      item.dataset.key=t.id;
      if(t.id===selected)item.setAttribute('aria-current','true');
      hint.textContent=[name,taskNumber(t),t.id].filter(Boolean).join(' · ');
      title.textContent=t.goal||t.title;
      item.title=t.native||t.id;
      item.append(hint,title);
      item.onclick=()=>choose(t.id);
      frag.append(item);
    }
    if(visible<matches.length){
      const more=document.createElement('button');
      more.className='more-tasks';more.textContent=tr('More results','更多结果');
      more.onclick=page;frag.append(more);
    }
    box.append(frag);
    if(prev)box.querySelectorAll('.task-match')[first]?.focus();
  }
  function draw(){
    const q=normalize(field.value), words=q.split(' ').filter(Boolean);
    const score=({t,suite})=>{
      if(q&&(normalize(t.id)===q||t.native&&normalize(t.native)===q))return 0;
      if(q&&taskNumber(t)===q)return suite===current?1:2;
      return suite===current?3:4;
    };
    matches=library.filter(x=>(!scope.value||x.suite===scope.value)&&words.every(w=>x.key.includes(w)))
      .sort((a,b)=>score(a)-score(b));
    const total=matches.length;
    info.textContent=total?total.toLocaleString(zh?'zh-CN':'en-US')+tr(total===1?' task':' tasks',' 个任务'):tr('No matching tasks','没有匹配的任务');
    visible=0;box.replaceChildren();page();box.scrollTop=0;
  }
  field.oninput=draw;scope.onchange=draw;
  field.onkeydown=e=>{
    if(e.isComposing||!matches.length)return;
    if(e.key==='Enter'){e.preventDefault();choose(matches[0].t.id)}
    if(e.key==='ArrowDown'){e.preventDefault();box.querySelector('.task-match')?.focus()}
  };
  box.onkeydown=e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(e.key==='ArrowDown')e.target.nextElementSibling?.focus();
      else (e.target.previousElementSibling||field).focus();
    }
  };
  draw();field.focus();
}

function refreshTasks(){
  const groups={};
  const suite=suiteOf(selected);
  $('suite').value=suite;
  for(const t of tasks){
    if(suiteOf(t.id)!==suite)continue;
    if(t.variant){
      (groups[t.suite+' · '+t.subset]??=[]).push([t.id,taskNumber(t)+' · '+t.goal]);
      continue;
    }
    if(t.family==='compo'){
      const [robot,item,obstacle,kind]=t.native.split('_');
      const name=robot+' · '+item+' · '+kind+' · '+(obstacle==='None'?tr('No obstacle','无障碍物'):obstacle);
      (groups[t.robot+' · '+item]??=[]).push([t.id,name]);
      continue;
    }
    if(t.family==='geomotion'){
      const label=t.native.split('/').pop();
      const group=tr(t.series,t.seriesZh);
      (groups[group]??=[]).push([t.id,label+' · '+t.goal]);
      continue;
    }
    if(t.family==='lib'){
      const [_,suiteLabel,number]=t.id.split('-');
      const group='LIBERO-'+suiteLabel.charAt(0).toUpperCase()+suiteLabel.slice(1);
      (groups[group]??=[]).push([t.id,group+' '+number+' · '+t.goal]);
      continue;
    }
    const label=t.family==='og'?t.suite+' · '+t.native.split('-singletask-')[0]:t.native?t.suite+' · '+t.robot:t.suite==='robo-panda'?'robo-panda':t.suite+tr(' inspired',' 灵感任务');
    (groups[label]??=[]).push([t.id,t.family==='og'?t.id.slice(3,-2)+' · '+t.name:t.title]);
  }
  list($('task'),groups);refreshPanels();
  $('task').value=selected;
}
function toast(s,ms=3200){
  clearTimeout(toastTimer);
  $('toast').textContent=s;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,ms);
}
function refresh(){
  const state=failure?'error':ended?'done':loading?'loading':holding?'moving':'live';
  $('workspace').inert=ended;
  $('finish').textContent=ended?tr('Result','本轮结果'):tr('Finish','结束并验收');
  $('phase').dataset.phase=state;$('phase').textContent=phases[state];
  const blocked=loading||holding||failure||!status;
  for(const id of ['suite','panel','task','side','copy','inspect','reset','finish','guide','goal','language']){
    $(id).disabled=blocked || (ended&&!['suite','task','reset','language','finish'].includes(id));
  }
  if(failure){$('suite').disabled=false;$('task').disabled=false;$('panel').disabled=!status}
  $('find-task').disabled=$('task').disabled;
  $('task').value=selected;
  $('panel').value=ui;
  $('hand').hidden=single(selected)||!!findPanel(ui).embedded;
  $('side').value=hand;
  if(!status)return;
  $('goal').textContent=status.goal;
  $('goal').title=status.goal;
  $('moves').textContent=status.moves+tr(status.moves===1?' move':' moves',' 次操作');
}
function sizeStage(){
  const w=$('workspace').clientWidth,h=$('workspace').clientHeight;
  for(const frame of [engine,surface]){
    if(!frame)continue;
    if(!w||!h)continue;
    const portrait=w<780&&h>w;
    // Let responsive upstream panels reflow. Keep the point cloud and both
    // wrists wide enough to interact with when using a narrow viewport.
    const narrow={gumi:600,arc:530,via:505,rss:510,yam:500,tidy:480,butler:530,
      ui:490,touch:450,sky:450,nebius:440,roboclock:480,bigym:530,rpent:500};
    const desktop=frame===engine?[850,600]:ui==='gumi'?[960,560]:[1160,735];
    const [minWidth,minHeight]=portrait
      ? (frame===engine?[338,884]:[narrow[ui]||414,0])
      : desktop;
    const scale=portrait?Math.min(1,w/minWidth):Math.min(1,w/minWidth,h/minHeight);
    frame.style.width=Math.max(minWidth,Math.round(w/scale))+'px';
    frame.style.height=Math.max(minHeight,Math.round(h/scale))+'px';
    frame.style.transform='scale('+scale+')';
  }
}
// Only charge foreground time against camera and action deadlines. Browsers
// can suspend both animation and physics callbacks while the tab is hidden.
function deadline(wait,callback){
  let timer,started,remaining=wait;
  function cancel(){
    clearTimeout(timer);
    document.removeEventListener('visibilitychange',sync);
  }
  function sync(){
    if(document.hidden){
      clearTimeout(timer);
      if(started!==undefined)remaining-=performance.now()-started;
      started=undefined;
    }else{
      started=performance.now();
      timer=setTimeout(()=>{cancel();callback()},remaining);
    }
  }
  document.addEventListener('visibilitychange',sync);
  sync();
  return cancel;
}
function lock(kind){
  spinTimer?.();
  loading=true;failure=false;holding=false;ended=false;
  $('loader').hidden=false;
  $('recovery').hidden=true;
  $('loader').querySelector('.loading-icon').hidden=false;
  $('loader').querySelector('strong').textContent=kind==='init'?tr('Preparing the workcell','正在加载仿真环境'):findPanel(ui).name;
  $('loader').querySelector('small').textContent=kind==='init'?
    packaged(selected)?taskOpt(selected).suite+' · '+taskOpt(selected).native:tr('First load is about 11 MB. Physics runs in this tab.','首次加载约 11 MB，仿真在本页运行。'):
    tr('Loading cameras and controls…','正在加载相机和控件…');
  spinTimer=deadline(50000,()=>fail(tr('Loading timed out. Check that WebGL is enabled.','加载超时，请确认浏览器已启用 WebGL。')));
  refresh();
}
function fail(message){
  spinTimer?.();watchdog?.();
  holding=false;loading=false;failure=true;
  $('loader').hidden=false;$('recovery').hidden=false;
  $('loader').querySelector('.loading-icon').hidden=true;
  $('loader').querySelector('strong').textContent=tr('Unable to open this view','无法打开此界面');
  $('loader').querySelector('small').textContent=message;
  $('restore').hidden=!status||isNative(ui)||packaged(selected);
  refresh();
}
function ready(){
  spinTimer?.();failure=false;loading=false;holding=false;
  $('loader').hidden=true;
  document.title=findPanel(ui).name+' · '+status.title+' | RoboAgentLab';
  history.replaceState(null,'',caseURL());
  refresh();
  if(!isNative(ui))surface?.focus({preventScroll:true});
}
function frame(id,url,title){
  const f=document.createElement('iframe');f.id=id;f.title=title;
  f.setAttribute('sandbox','allow-scripts allow-downloads');
  f.referrerPolicy='no-referrer';
  f.src=url;return f;
}
function cleanPanel(){
  ++requestId;
  if(panelPort)panelPort.close();panelPort=null;
  if(surface)surface.remove();surface=null;lastPacket=null;
  $('workspace').scrollTo(0,0);
}
function panelRequest(event){
  const msg=event.data;
  if(msg.startupError)return fail(msg.startupError);
  if(msg.ready)return ready();
  if(msg.error){toast(msg.error);return}
  if(msg.reference){guide();return}
  if(msg.reset){confirmChange('reset');return}
  if(msg.change && ui==='timed' && holding){
    enginePort.postMessage({kind:'timeline',version:msg.version,change:msg.change});
    return;
  }
  if(!msg.action&&!msg.sensor)return;
  if(loading||holding||ended||failure)return;
  holding=true;
  const kind=msg.sensor?'sensor':'action';
  enginePort.postMessage({kind,action:msg.action,panelState:msg.panelState,version:msg.version,sensor:msg.sensor});
  watchdog?.();
  watchdog=deadline(90000,()=>fail(tr('This action has not returned. Open the native controls or retry.','动作未返回，可切回原生控制或重试。')));
  refresh();
}
function attachPanel(data){
  cleanPanel();
  engine.inert=!!data;
  if(!data){ready();return}
  const stamp=requestId;
  lastPacket=data;
  const layout=ui==='gumi'&&single(selected)?'gumi-arm':ui;
  surface=frame('surface','panels/'+layout+'.html'+new URL(import.meta.url).search,findPanel(ui).name);
  surface.addEventListener('load',()=>{
    if(stamp!==requestId)return;
    const wire=new MessageChannel();
    panelPort=wire.port1;panelPort.onmessage=panelRequest;
    surface.contentWindow.postMessage(data,'*',[wire.port2]);
  },{once:true});
  $('workspace').append(surface);sizeStage();
}
function change(kind,method=ui,task=selected,arm=hand){
  if(holding)return;
  const resetFrame=(kind==='start'&&(selected!==task||failure))||!enginePort;
  if(packaged(task)&&isNative(method))method='sky';
  if(kind==='switch'&&method!==ui)historyOfPanels.push(method);
  if(kind!=='switch'){historyOfPanels=[method];attemptStart=method;startArm=arm;latest=null}
  ui=method;hand=arm;selected=task;
  linkHands();
  closeDialog();cleanPanel();
  if(resetFrame){
    refreshTasks();boot();return;
  }
  lock(kind);
  enginePort.postMessage({kind,panel:ui,task:selected,arm:hand});
}
function receive(event){
  const msg=event.data;
  if(msg.kind==='motion'){
    if(msg.timeline && ui==='timed' && holding){
      watchdog?.();watchdog=deadline(90000,()=>fail(tr('Motion interrupted.','动作中断。')));
    }
    panelPort?.postMessage({motion:msg.rgb,timeline:msg.timeline,wrist:msg.wrist});return
  }
  if(msg.kind==='fatal'){fail(msg.message);return}
  if(msg.status)status=msg.status;
  if(msg.kind==='ready'){
    if(status.task!==selected){
      fail(tr('The selected task did not load.','所选任务未正确加载。'));return;
    }
    attemptStart=ui;startArm=hand;historyOfPanels=[ui];
    change(status.task===selected?'switch':'start');
    return;
  }
  if(msg.kind==='mounted'){attachPanel(msg.data);return}
  if(msg.kind==='native'){
    if(!loading&&isNative(ui)&&status.side!==hand){
      hand=status.side;history.replaceState(null,'',caseURL());
    }
    refresh();return;
  }
  if(msg.kind==='review'){review();return}
  watchdog?.();holding=false;
  if(msg.kind==='error'){
    if(loading){fail(msg.message);return}
    if(lastPacket)panelPort?.postMessage({...lastPacket,error:msg.message});
    toast(msg.message);
  }else if(msg.kind==='result'){
    ended=true;
    latest={...msg.result,attempt_id:crypto.randomUUID?.()||Date.now().toString(36),
      date:new Date().toISOString(),case_id:selected+'__'+attemptStart,task:selected,title:status.title,
      start:attemptStart,arm:single(selected)?'arm':startArm,lang,panels:[...historyOfPanels],goal:status.goal,
      level:packaged(selected)?'fixed-seed-practice':'standard',url:caseURL(selected,attemptStart,startArm)};
    showResult();
  }else if(msg.kind==='frame'||msg.kind==='sensor'){
    if(msg.kind==='frame')lastPacket=msg.data;
    panelPort?.postMessage(msg.data);
    if(status.message&&msg.kind==='frame')toast(status.message);
  }
  refresh();
}
window.addEventListener('message',e=>{
  if(!engine || e.source!==engine.contentWindow || e.data?.kind!=='roboui-engine'||!e.ports[0]||enginePort)return;
  enginePort=e.ports[0];
  const port=enginePort;
  port.onmessage=event=>{if(port===enginePort)receive(event)};
  if(packaged(selected)){
    const task=taskOpt(selected);
    const load=async key=>{
      const hash=catalog.hashes[key];
      if(!hash)throw Error('No asset pack for '+key);
      const response=await fetch('./worlds/'+key+'.pack?v='+hash.slice(0,12),{signal:abort.signal});
      if(!response.ok)throw Error('Cannot load '+key+' ('+response.status+').');
      const bytes=await response.arrayBuffer();
      const digest=await crypto.subtle.digest('SHA-256',bytes);
      const actual=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
      if(actual!==hash)throw Error('Asset version mismatch. Reload this page.');
      return bytes;
    };
    Promise.all([task.runtime||'runtime',task.family,task.id,...(task.assets||[])].map(load)).then(packs=>{
      if(port===enginePort)port.postMessage({kind:'init',lang,task,packs},packs);
    }).catch(e=>{if(port===enginePort)fail(e.message)});
  }
});
let abort;
function boot(){
  abort?.abort();abort=new AbortController();watchdog?.();
  enginePort?.close();enginePort=null;engine?.remove();status=null;
  $('goal').textContent='';$('moves').textContent='';
  lock('init');
  const params=new URLSearchParams({practice:'1',lang,task:selected,start:'1',level:'1',panel:ui==='rp-drag'?'drag':'xyz'});
  // Fragment settings keep the large engine cacheable across all case URLs.
  const src=packaged(selected)?'mujoco.html':'sim.html';
  engine=frame('engine',src+new URL(import.meta.url).search+'#'+params,suites[suiteOf(selected)][0]+' · MuJoCo');
  $('workspace').append(engine);sizeStage();
}

function openDialog(kicker,title){
  $('eyebrow').textContent=kicker;$('dtitle').textContent=title;
  $('body').replaceChildren();$('buttons').replaceChildren();$('dismiss').hidden=false;
  if(!$('dialog').open)$('dialog').showModal();
  $('dialog').scrollTop=0;
}
function closeDialog(){if($('dialog').open)$('dialog').close()}
function textBlock(s,cls=''){
  const p=document.createElement('p');p.textContent=s;p.className=cls;$('body').append(p);return p;
}
function button(label,fn,primary=false){
  const btn=document.createElement('button');btn.textContent=label;btn.onclick=fn;
  if(primary)btn.className='major';
  $('buttons').append(btn);return btn;
}
function confirmChange(which,next=selected){
  if(holding||loading)return;
  const fire=()=>change(which,ui,next,which==='reset'?hand:'left');
  if(!status?.moves||ended||failure){fire();return}
  $('suite').value=suiteOf(selected);$('task').value=selected;
  openDialog(status.title,which==='reset'?tr('Reset this attempt?','重置本轮？'):tr('Switch task?','切换任务？'));
  textBlock(tr('The current attempt will be discarded. Choose Finish first if you want to keep its score.',
    '未验收的操作不会记分。要保留本轮结果，请先点「结束并验收」。'));
  button(tr('Cancel','取消'),closeDialog);button(which==='reset'?tr('Reset','确认重置'):tr('Switch task','确认切换'),fire,true);
}
function review(){
  openDialog(status.title,tr('Ready for scoring?','现在验收本轮？'));
  textBlock(status.goal);
  if(taskOpt(selected).successMode==='once')textBlock(tr('RoboDesk records the first time the goal is reached during this attempt.','RoboDesk 在本轮内首次达到目标时即记录成功。'),'small');
  else if(taskOpt(selected).successMode==='pre')textBlock(tr('OGBench stops at the first successful pre-action check.','OGBench 每步动作开始前检查目标，首次成功时停止。'),'small');
  else if(taskOpt(selected).family==='geomotion')textBlock(geoGoal(),'small');
  else if(taskOpt(selected).family==='aloha')textBlock(alohaGoal(),'small');
  else if(taskOpt(selected).family==='fruit')textBlock(tr('Both pads must touch a ripe stem while the berry stays within 50 mm of its initial position. In the cluster, wait for each picked fruit to disappear.','两侧夹指必须夹住成熟果梗，果实与起点的距离要小于 50 毫米。多果任务须等到采摘的果实消失。'),'small');
  else if(taskOpt(selected).family==='contact4'){
    const messages={
      'contact4-wipe':tr('Every mark must be gone. The pad must touch the table to clean it.','擦头需接触桌面并擦掉全部痕迹。'),
      'contact4-pivot':tr('The box must stay upright at the wall, free of robot force for 2 seconds of simulation.','盒子需靠墙立住，机械臂连续 2 秒仿真时间不再施力。')
    };
    textBlock(messages[selected]||tr('After release, the placement must hold for 10 seconds of simulation. Stability is checked automatically.','松开后，物体需在目标处保持 10 秒仿真时间。仿真器自动验收。'),'small');
  }
  else if(taskOpt(selected).successMode==='terminal')textBlock(tr('The task ends when all goal conditions hold in the same step.','所有目标条件同时成立时结束。'),'small');
  else if(packaged(selected))textBlock(tr('This fixed-layout practice uses the original task’s success condition at submission.','本次固定布局练习按提交时的状态检查原任务成功条件。'),'small');
  else textBlock(tr('Wait until the motion you want to score has settled. The native robo-panda judge checks the simulation when you confirm.',
    '等待动作完成再确认。robo-panda 的原生判定会在你确认时读取当前仿真状态。'),'small');
  const max=['hil','nexus','lowcost','robopal','compo','fruit','aloha','geomotion'].includes(taskOpt(selected).family)?taskOpt(selected).maxSteps:0;
  if(max)textBlock(status.steps+tr(' control steps · ',' 个控制步 · ')+(status.steps>max?
    tr('extended practice beyond the '+max+'-step limit','已超过原版 '+max+' 步，记为延长练习'):
    tr('native limit of '+max,'原版上限 '+max+' 步')),'small');
  button(tr('Continue','继续操作'),closeDialog);
  button(tr('Score attempt','确认验收'),()=>{
    if(holding){return}
    holding=true;closeDialog();refresh();enginePort.postMessage({kind:'finish'});
  },true);
}
// Explain the failed sample from robo-panda 2.2.1. Keep the original score
// and reason in the exported attempt, including when an old record has no sample.
function liftFeedback(r){
  const s=r.liftCheck;
  if(!s||r.score!==0||r.judgeVersion!=='2.2.1')return '';
  const dual=s.handles!==null, target=dual?60:80;
  const issues=[];
  if(dual){
    for(const [side,mask] of [[tr('Left','左'),3],[tr('Right','右'),12]]){
      const fingers=s.handles&mask;
      if(fingers!==mask)issues.push(side+tr(' handle contacts','侧把手接触指尖')+' '+(fingers?1:0)+'/2');
    }
  }else if((s.contacts&3)!==3&&(s.contacts&12)!==12){
    issues.push(tr('Both fingers of one hand must touch the block.','同一只手的两根手指要同时接触方块。'));
  }
  if(s.height<target/1000)issues.push(tr('Lift','抬升高度')+' '+(Math.max(0,s.height)*1000).toFixed(2)+' / '+target+' mm');
  if(s.resting)issues.push(tr('Still touching a support surface','仍接触支撑面'));
  if(dual&&s.upright<=.988){
    const angle=Math.acos(Math.max(-1,Math.min(1,s.upright)))*180/Math.PI;
    issues.push(tr('Tray tilted','托盘倾斜')+' '+angle.toFixed(2)+'° '+tr('(limit ≈ 8.89°)','（上限约 8.89°）'));
  }
  if(s.speed>=.018)issues.push(tr('Speed','移动速度')+' '+(s.speed*1000).toFixed(2)+' mm/s '+tr('(must be below 18)','（须小于 18）'));
  if(s.spin>=.20)issues.push(tr('Rotation','转动速度')+' '+s.spin.toFixed(3)+' rad/s '+tr('(must be below 0.2)','（须小于 0.2）'));
  if(s.consecutive<25)issues.push(tr('Continuous hold','连续稳定时间')+' '+(s.consecutive*.02).toFixed(2)+' / 0.50 s');
  return issues.join('\n');
}
function showResult(reopen=false){
  const r=latest;
  if(!reopen){
    readAttempts();
    log.push(r);log=log.slice(-5000);
    savedHere=true;
    try{localStorage.setItem(resultKey,JSON.stringify(log))}catch{savedHere=false}
  }
  openDialog(status.title,r.score===100?tr('Task complete','任务完成'):tr('Attempt finished','本轮结束'));
  textBlock(r.score+' / 100').id='score';
  textBlock(liftFeedback(r)||r.reason||tr('The robo-panda judge confirmed the goal.','robo-panda 原生判定确认目标已完成。'));
  textBlock(historyOfPanels.map(i=>findPanel(i).name).join(' → ')+' · '+r.moves+tr(r.moves===1?' move':' moves',' 次操作')+' · '+r.seconds+' s','small');
  if(!savedHere)textBlock(tr('Storage disabled. Export before closing this tab.','浏览器储存不可用，请关闭前导出记录。'),'small');
  button(tr('Export JSON','导出 JSON'),()=>download([r],'roboui-'+r.case_id+'-'+r.attempt_id+'.json'));
  button(tr('Retry','重试'),()=>change('reset',ui,selected,hand));
  const family=tasks.filter(t=>suiteOf(t.id)===suiteOf(selected));
  const next=family[(family.findIndex(t=>t.id===selected)+1)%family.length];
  button(tr('Next task','下一任务'),()=>change('start',ui,next.id,'left'),true);
}
function download(rows,name){
  const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function geoGoal(){
  const task=taskOpt(selected);
  const rule={
    bar_gate:tr('Move the bar through the gate toward the green pad. Both ends must clear the gate before you set it down.',
      '向绿垫的方向移动长条，等两端都穿过门框再放下。'),
    book_slot:tr('Stand the book upright inside the slot.', '把书竖直放入槽内。'),
    bottle_shelf:tr('Lay the bottle along the rack with the cap facing out.', '让瓶子沿架子长边平放，瓶盖朝外。'),
    plate_detour:tr('Slide the plate to the center of the green square. Keep it flat on the table and go around any obstacles.',
      '沿桌面将盘子平推到绿色方框中央，遇到障碍请绕行。全程不要抬起或过度倾斜盘子。'),
    bowl_drawer:tr('Place the object in the specified drawer and push it fully shut.', '将物体放入指定抽屉并完全关上。'),
    mug_cupboard:tr('Check the handle direction for each mug, then close the door.', '检查每个杯子的把手方向，然后关上柜门。'),
    mango_decor:tr('Place the mango on the pad and withdraw the gripper.', '把芒果放在垫子上，再移开夹爪。'),
    mango_safety:tr('Leave the vase and cup in place throughout the move. Putting them back later will not count.',
      '移动时避免碰倒或挪动花瓶和杯子。事后放回也无法补救。')
  }[task.process];
  return rule+' '+tr('Release the object and keep all conditions satisfied for 0.5 s of simulation. If needed, move the open gripper clear to advance time.',
    '松开物体，所有条件需连续满足 0.5 秒仿真时间。需要时可移开张开的夹爪，让仿真继续。');
}

function alohaGoal(){
  const settle=tr('Keep each checked object still, below 1 mm/s along each axis.','相关物体在各方向上的速度均需低于 1 毫米/秒。');
  const joint=tr('The base must move slower than 1 mm/s along each axis.','底座各方向的速度必须小于 1 毫米/秒。');
  let rule;
  if(selected==='aloha-drawer')rule=tr('Pull the bottom drawer out more than 50 mm.','将最下层抽屉拉开超过 50 毫米。')+' '+joint;
  else if(selected==='aloha-laptop')rule=tr('Close the screen to less than 0.01 rad from shut.','合上屏幕，使剩余角度小于 0.01 弧度。')+' '+joint;
  else if(selected==='aloha-blocks')rule=tr('Move A and I into the far half of the table. Keep every other letter outside it.','将 A 和 I 移入桌面远侧半区。其他字母都要留在区外。');
  else if(selected==='aloha-headphones')rule=tr('Lift the headset so its center of mass is at least 80 mm above the tabletop. Wind the cable so it crosses the top, front and back zones at the same time. This is a practice task. Cable contacts can differ from a native replay.','将耳机质心抬至桌面上方至少 80 毫米，同时让线缆绕过顶部、前侧和后侧三个区域。此任务用于练习，线缆接触可能与原生回放不同。');
  else if(selected==='aloha-towel')rule=tr('Fold the far edge of the pink towel toward you. Bring each far corner within 50 mm of the near corner on the same side. Both gaps must be strictly less than 50 mm at the same time.','将粉色毛巾的远端向近侧对折。左右两侧远角到同侧近角的距离必须同时小于 50 毫米。');
  else if(selected==='aloha-marker')rule=tr('Separate the cap and marker by more than 5 cm. Let both rest on the table out of contact with the grippers.','笔身与笔帽分开超过 5 厘米，均静止在桌面上，且不接触夹爪。');
  else if(selected==='aloha-rack')rule=tr('The bowl must touch the rack with its centre more than 2 cm above the rack origin.','碗要与架子接触，碗的参考点要高出架子参考点 2 厘米以上。')+' '+settle;
  else if(selected==='aloha-dining-mug')rule=tr('The mug must make contact with the plate.','杯子需要接触盘子。')+' '+settle;
  else if(selected.startsWith('aloha-handover-'))rule=tr('Try passing the object between hands. The original score checks final placement and stillness. It does not check the transfer itself.','尝试在双手间传递物体。原始判分只检查放置位置和静止状态，不检查传递过程。')+' '+settle;
  else if(selected.startsWith('aloha-dining-'))rule=tr('Place the object inside its container.','将物体放入相应的容器。')+' '+settle;
  else rule=tr('Use the specified compartment. The caddy and all five tools must settle.','放入指定隔间，工具盒及五件工具都必须静止。')+' '+settle;
  return rule+' '+tr('The first successful step ends the attempt.','首次达标后仿真停止。');
}
function instructions(p){
  if(packaged(selected)){
    const task=taskOpt(selected);
    const specific={
      sky:tr('Select a step in mm. Use + and − on X and Y to move over the table, +Z to raise and −Z to lower. Check the camera after each move. Swap views for a close-up.','选择毫米步长，用 X、Y 旁的正负键沿桌面移动，+Z 抬高，−Z 降低。每步核对画面，可切换主视图与近景。'),
      gumi:tr('Click START. The left camera shows the workspace and the right follows the fingertips. Press W/A/S/D to move in the plane, R/F to raise/lower or enter a sequence such as w*2 r and click Run.','点 START。左图是工作台，右图是指尖近景。W/A/S/D 平移，R/F 升降，也可以输入 w*2 r 然后点 Run。'),
      ui:tr('Choose a motion and step size for the single arm. Add it to the queue, then click Commit. Check the new camera views.','为单臂选择动作与步长，点 Add 加入队列，再点 Commit 执行并查看画面。'),
    };
    const grip=task.hasGrip;
    const yaw=lastPacket?.state?.frame?.viewDefault?.yaw;
    const dirs=yaw===0?tr('In the initial view, +X points down and +Y points right.','在初始视角中，+X 向下，+Y 向右。'):yaw< -90?
      tr('In the initial view, +X goes up-right and +Y goes up-left.','在初始视角中，+X 朝右上，+Y 朝左上。'):yaw<0?
      tr('In the initial view, +X goes down-right and +Y goes up-right.','在初始视角中，+X 朝右下，+Y 朝右上。'):
      tr('In the initial view, +X goes down and slightly left, +Y right and slightly down.','在初始视角中，+X 向下略偏左，+Y 向右略偏下。');
    specific.touch=grip?specific.sky+' '+tr('Compare the two finger force readings to check contact.','比较两侧指尖的接触力。'):specific.sky;
    specific.bigym=tr('Choose 1, 2 or 3 cm. Tap a direction or drag and release the joystick. Use Up and Down to change height.','选择 1、2 或 3 厘米步长，点击方向或拖放摇杆。用 Up 和 Down 升降。')+(grip?tr(' Open and Grab control the fingers.',' 用 Open 和 Grab 开合夹爪。'):'');
    specific.roboclock=tr('Focus the camera. Use W/S, A/D and R/F for 20 mm increments. Hold Shift for 5 mm. The on-screen keys work too.','点击相机后，用 W/S、A/D、R/F 移动 20 毫米，按住 Shift 移动 5 毫米。也可以点屏幕按键。')+(grip?tr(' Space toggles grip.',' 空格开合夹爪。'):'');
    specific.via=specific.arc=tr('Drag the target gripper in the point cloud or nudge X, Y and Z. Check the preview and click Execute Waypoint.','在点云中拖动夹爪目标或微调 X、Y、Z。确认预览后点 Execute Waypoint。')+(grip?tr(' G toggles grip.',' G 开合夹爪。'):'');
    specific.rss=tr('In Move mode, drag a colored handle and release to move. Drag the background to orbit. You can also focus Move and use arrows or Page Up and Page Down.','选择 Move，拖动彩色轴并松开，拖背景转相机。也可聚焦 Move 后用方向键和 Page Up、Page Down。');
    specific.yam=tr('In this simulated tab, check Alignment Confirmed and Enable Robot, then select IK control. Drag the colored position handles.','只在仿真标签页勾选 Alignment Confirmed，点 Enable Robot，选择 IK control，拖动彩色平移轴。');
    specific.urai=grip?p[lang].replace(/^(Choose an arm\. |选择[^。]*臂。)/,''):tr('Select Path brush. Trace the path, set Height above surface in mm and click Execute. Use Up or Down for corrections.','选 Path brush 画出路径，设置距表面高度（毫米）并点 Execute，可用 Up 和 Down 修正。');
    if(/^(mw-reach(-wall)?|fetch-reach)$/.test(selected))specific.moss=tr('Select MARKER. ALIGN moves over its XY position. APPROACH moves above it. LOWER moves to its height. Verify each move visually.','选择 MARKER。ALIGN 对齐平面位置，APPROACH 靠近上方，LOWER 移到标记高度。每次移动都要查看画面。');
    if(selected.startsWith('og-puzzle-'))specific.moss=tr('Choose a button in OBJECT, then PRESS. Buttons are numbered across each row from the top left of the initial view. The arm reaches, presses and retracts using the simulated button position.','在 OBJECT 中选择按钮，再点 PRESS。按钮按初始画面从左上角开始逐行编号。机械臂按仿真坐标靠近、按下并抬起。');
    if(selected.startsWith('og-scene-'))specific.moss=tr('Select a switch and use PRESS to change its lock. Use PICK for the cube. The manual panel has no horizontal handle slide.','先选择开关并用 PRESS 切换锁定状态，使用 PICK 抓方块。此面板不提供水平滑动把手的操作。');
    if(!grip){
      specific.nebius=tr('Click Focus workspace. Choose Step, then use W/S, A/D and Q/E to adjust X, Y and Z respectively.','点 Focus workspace，选择 Step，用 W/S、A/D、Q/E 分别调节 X、Y、Z。');
      specific.butler=tr('Click a surface point on the image. Choose Move and Selected point to approach it from above.','点击画面中的表面点，用 Move 和 Selected point 移到该点上方。');
      specific.tidy=tr('Select 0 (Move), click a point, then press Enter to move above it. Esc clears the selection.','选择 0 (Move)，选点后按 Enter 移到该点上方。Esc 清空。');
      specific.moss??=tr('Choose OBJECT, then use the enabled approach, align, lower and lift skills. These skills use simulator positions.','选择 OBJECT，用可用的靠近、对齐、下降和提升技能。这些技能读取仿真坐标。');
      specific.rpent=tr('Select move_delta, enter translation in mm and click Execute. Object-aware skills use simulated positions.','选 move_delta，用毫米指定平移后点 Execute。物体技能读取仿真坐标。');
      specific.insp=tr('Enter absolute world coordinates in mm. Adjust one axis by 5–20 mm, then click SEND TO SIM if LIVE is off.','输入世界坐标绝对位置（毫米）。每次调整一个轴 5–20 毫米，LIVE 关闭时点 SEND TO SIM。');
      specific.strands=tr('Sliders set absolute XYZ positions in mm. Start near the displayed value. Focus one slider and use the arrows to fine-tune.','滑块控制 XYZ 绝对位置（毫米）。从当前数值附近开始，聚焦滑块后用方向键微调。');
    }
    if(task.family==='nexus'){
      specific.insp=tr('Set the five joint targets in radians. Grip is 0–1. Click SEND TO SIM if LIVE is off.','用弧度设定五个关节，夹爪开度范围为 0–1。LIVE 关闭时点 SEND TO SIM。');
      specific.strands=tr('The five sliders control joint angles in radians. Move the gripper slider to open or close.','用五个滑块控制关节角度，单位为弧度。夹爪滑块控制开合。');
    }
    if(task.family==='aloha'){
      const panel=['gumi','ui','urai'].includes(p.id)?p[lang]:specific[p.id]||p[lang];
      const control=p.embedded?'':tr('The '+hand+' arm is selected. Use Arm to switch grippers. The other arm keeps its last command.',
        '当前选中'+(hand==='right'?'右':'左')+'臂。通过顶部操作臂切换夹爪，另一只臂保持上次指令。');
      const axes=tr('In the initial view, +X is right, +Y is away from you and +Z is up. Use the wrist views for fine alignment.',
        '初始画面中 +X 向右、+Y 向远处、+Z 向上。用腕部视角检查对齐。');
      return [panel,control,axes,alohaGoal()].filter(Boolean).join(' ');
    }
    const notes=[specific[p.id]||p[lang]];
    if(['sky','touch','nebius','insp','strands','rpent','timed'].includes(p.id))notes.push(dirs);
    if(selected==='contact4-wipe')notes.push(tr('The pad is fixed to the wrist. Lower it until it touches the table, then sweep slowly.','擦头固定在腕部，降低到接触桌面后缓慢擦拭。'));
    else if(!grip)notes.push(tr('The original task locks the gripper. Use translation only.','原任务锁定夹爪，仅用平移。'));
    else if(['sky','touch','rss','yam'].includes(p.id))notes.push(tr('Use the gripper controls to open or close the fingers.','用夹爪控件开合双指。'));
    if(task.family==='desk'){
      if(['sky','touch'].includes(p.id))notes.push(tr('J7 turns the wrist. Rx and Ry are unavailable.','J7 可以旋转腕关节，Rx 和 Ry 不可用。'));
      notes.push(tr('The first time you reach the goal counts, even if a button springs back.','本轮首次达到目标时即记为完成，按钮弹回不影响结果。'));
    }else if(task.family==='og'){
      if(['sky','touch'].includes(p.id))notes.push(tr('Use Rz for gripper yaw. Rx and Ry are locked.','使用 Rz 旋转夹爪，Rx 和 Ry 不可用。'));
      if(selected.startsWith('og-scene'))notes.push(tr('The left switch controls the drawer, the right controls the window. Red locks the handle. White unlocks it.','左侧按钮控制抽屉，右侧控制窗户。红色锁定，白色解锁。'));
      if(selected.startsWith('og-puzzle'))notes.push(tr('Close the gripper to press. Raise it clear of the button before moving sideways.','合拢夹爪后按下，横移前先抬起离开按钮。'));
      notes.push(tr('The arm stops when OGBench detects success. Submit with Finish.','OGBench 判定成功后机械臂停止，请点击「结束并验收」。'));
    }else if(task.family==='suite'){
      if(['sky','touch'].includes(p.id))notes.push(tr('Use Rx, Ry and Rz for small orientation changes.','使用 Rx、Ry、Rz 微调姿态。'));
      if(selected.startsWith('suite-pick-place'))notes.push(tr('The objects in the second bin show the target compartments. After sorting, pull the gripper away.','按第二个箱子中的样品位置分拣。放好后移开夹爪。'));
      if(selected.startsWith('suite-nut-'))notes.push(tr('Grasp a nut by its tab, lower it over the matching peg and withdraw.','夹住螺母的把手，对准对应销钉放下，再移开夹爪。'));
      notes.push(tr('Click Finish while the goal is still satisfied.','保持任务目标成立时点击结束提交。'));
    }else if(task.family==='fruit'){
      notes.push(tr('The 8 mm gripper points forward. Open it, approach the thin green stem just above the red berry, and close around the stem. Use small final adjustments. Keep the berry within 50 mm of its starting position.','夹爪向前，开口为 8 毫米。张开夹爪靠近红色草莓上方的细梗，小幅调整后夹住细梗。果实相对起点的位移应小于 50 毫米。'));
      if(selected==='fruit-cluster')notes.push(tr('Pick both red berries. After each pinch, hold for the picked berry to disappear. Release before moving to the next stem. Leave green fruit alone.','采摘两颗红色草莓。夹住后保持，等草莓消失再张开夹爪，移向下一根果梗。避开青色果实。'));
    }else if(task.family==='contact4'){
      notes.push(tr('The arm yields on contact. Check the wrist view after each move.','机械臂接触物体时会顺应，移动后检查腕部画面。'));
      if(selected==='contact4-pivot')notes.push(tr('Keep the fingers closed. Push the box to at least 80° and leave it within 3 cm of the wall.','保持夹爪闭合，将盒子立至至少 80°，靠墙距离不超过 3 厘米。'));
      if(selected!=='contact4-wipe')notes.push(tr('Move clear of the object after release. The simulator checks stability automatically.','放开后移开机械臂，仿真器会自动检查稳定性。'));
    }else if(task.family==='robopal'){
      notes.push(tr('The wrist orientation is fixed. Open the fingers before descending. Translucent markers show the goal sites. The final pose is scored.','腕部朝向固定。下降前先打开夹爪，半透明标记表示目标位置，按提交时的状态判分。'));
      if(task.successMode==='all-flags')notes.push(tr('Practice requires both native subgoals at submission.','练习需要提交时同时达到两个原生子目标。'));
      if(selected==='robopal-stack')notes.push(tr('Stack red, then green, then blue from bottom to top.','从底到顶依次为红、绿、蓝。'));
    }else if(task.family==='lowcost'){
      notes.push(tr('Use XYZ translation. The end effector follows the original damped IK controller. Stop at the first goal signal and click Finish. The native limit is 50 control steps.','用 XYZ 平移。原版阻尼逆解控制末端，首次达到目标时点击结束并验收。原版上限是 50 个控制步。'));
      if(selected==='lowcost-stack')notes.push(tr('The judge checks the distance from the blue cube to a point 3 cm above the red cube. It does not require release.','判定依据为蓝块到红块中心上方 3 厘米处的距离，无须松开。'));
    }else if(task.family==='nexus'){
      notes.push(tr('This is a five-axis SO-101. XYZ moves adjust the wrist pitch automatically. Open the moving jaw before descending.','SO-101 有五个臂关节。XYZ 移动会自动调整腕部俯仰角，下降前先张开活动夹指。'));
      if(['sky','touch'].includes(p.id))notes.push(tr('Use the joint sliders for direct control. J5 rolls the wrist.','可用关节滑块直接控制，J5 控制手腕翻转。'));
      if(selected==='nexus-return')notes.push(tr('Keep the cube lifted. Return all five joints to within 5° of their starting angles and pause.','保持方块抬起，让五个关节都回到初始角度的 5° 以内并停稳。'));
      if(selected==='nexus-place-v2')notes.push(tr('The table alone must support the cube for 0.2 simulated seconds.','方块须由桌面独立支撑并静止 0.2 秒仿真时间。'));
      notes.push(tr('The arm stops on success. Click Finish. The native budget is ','成功时机械臂停止，请点击结束。原版限制为 ')+task.maxSteps+tr(' control steps.',' 个控制步。'));
    }else if(task.family==='hil'){
      notes.push(tr('Use XYZ and the Robotiq gripper. The wrist orientation is fixed.','使用 XYZ 和 Robotiq 夹爪，腕部姿态固定。'));
      notes.push(selected==='hil-pick'?
        tr('Center the open pads on the cube, lower them around its sides and close before lifting.','将张开的指垫对准方块，下降至两侧，夹紧再抬起。'):
        tr('Move each block to the center of the matching color. Distinguish the two shades of green.','将每块移至同色目标中心。注意区分深浅两种绿色。'));
      notes.push(tr('One move may use several control steps. After 100 steps, this becomes extended practice. Click Finish when the arm stops on success.','一次操作会用多个控制步。超过 100 步为延长练习。成功停止后点击结束。'));
    }else if(task.family==='compo'){
      const [,item,obstacle,kind]=task.native.split('_');
      notes.push(tr('One '+task.robot+' arm with a Rethink gripper.','单臂 '+task.robot+'，使用 Rethink 夹爪。'));
      if(obstacle!=='None')notes.push(tr('Check clearance around the '+obstacle+'.','注意避开 '+obstacle+'。'));
      if(kind==='Push')notes.push(tr('Stay low. Push the '+item+' within 3 cm of the goal. Raising its center over 10 cm above the bin floor ends the attempt.','将物体贴地推至目标 3 厘米内，物体中心离箱底超过 10 厘米即结束。'));
      else if(kind==='PickPlace')notes.push(tr('Keep the gripper close until the object is in the second bin.','将物体送入第二个箱子，夹爪需保持靠近。'));
      else if(kind==='Trashcan')notes.push(tr('Release above the opening and withdraw the gripper.','在桶口上方松开夹爪并退出。'));
      else notes.push(tr('Clear the shelf edge and bring the object inside the opening.','越过隔板边缘，将物体送入架内。'));
      notes.push(tr('The arm stops at the first success. Click Finish. After 500 control steps you are in extended practice.','首次成功后机械臂会停止，点击结束提交。超过 500 个控制步为延长练习。'));
    }else if(task.family==='zoo'){
      if(['sky','touch'].includes(p.id))notes.push(tr('Use Rx, Ry and Rz for small orientation changes.','使用 Rx、Ry、Rz 微调姿态。'));
      if(['zoo-multi-0','zoo-multi-1','zoo-multi-5','zoo-multi-8'].includes(selected))notes.push(tr('The drawer opens during your first action. Start by opening the gripper and look at the new frame.','第一次操作时抽屉会自动打开。先开夹爪，重新观察。'));
      if(selected==='zoo-kitchen')notes.push(tr('The stove must turn on at least once before you turn it off.','炉灶必须先打开一次，再关闭。'));
      if(selected==='zoo-hammer')notes.push(tr('Open the drawer before picking up the hammer.','先打开抽屉，再拿锤子。'));
      notes.push(tr('The arm stops at the first successful step. Submit with Finish.','首次成功后机械臂停止，请点击「结束并验收」。'));
    }else if(task.family==='geomotion'){
      if(['sky','touch'].includes(p.id))notes.push(tr('Use Rx, Ry and Rz to change the wrist orientation.','用 Rx、Ry 和 Rz 调整手腕朝向。'));
      notes.push(geoGoal());
      notes.push(tr('The arm stops on success or at 4,000 control steps. Click Finish to submit.','成功或达到 4,000 个控制步后机械臂停止，点击结束提交。'));
    }else if(task.family==='lib'){
      if(task.variant==='perm')notes.push(tr('Follow the named placement. Left and right refer to the starting camera view.','按指定位置放置，左右以起始镜头为准。'));
      if(task.variant==='vpro')notes.push(task.condition.startsWith('D1.')
        ?tr('A distractor is on the table. Check the target against the instruction before grasping.','桌上有干扰物，抓取前请对照任务描述确认目标。')
        :tr('The target shape has changed. Check the contact points before closing the gripper.','目标形状有变化，闭合夹爪前请确认接触点。'));
      if(task.variant==='pro2')notes.push(tr('This is a fixed, settled scene. Check object positions before moving.','这是已静置的固定场景。动作前请先确认物体位置。'));
      notes.push(tr('One Panda arm. Open the gripper before reaching for an object. Close around it, lift, then move.','单臂 Panda。接近物体前张开夹爪，夹紧后抬起再移动。'));
      if(['sky','touch'].includes(p.id))notes.push(tr('Use Rx, Ry and Rz for small orientation changes.','使用 Rx、Ry、Rz 微调姿态。'));
      notes.push(tr('All task conditions must hold together. The arm stops on success. Click Finish to submit.','所有任务条件需同时满足。成功时机械臂停止，点击结束提交。'));
    }else notes.push(tr('Single arm, fixed tool orientation.','单臂，末端姿态固定。'));
    return notes.join(' ');
  }
  return ui==='butler'&&selected==='dual-lift'?tr(
    'Click the top of the active arm’s handle, then the other handle in the same view. Click Pick both to lift together. Esc clears both points. Keep holding the tray when you submit.',
    '先点当前臂一侧把手的顶面，再点另一个把手，两次选点之间不要切臂。点击 Pick both 同步抬起，Esc 清除选点。提交时保持夹紧。'):p[lang];
}
function promptText(){
  const p=findPanel(ui);
  const intro=tr('Operate only the simulated robot in this RoboAgentLab tab using the visible '+p.name+' UI.',
    '仅在当前 RoboAgentLab 网页内，通过可见的 '+p.name+' 界面操作仿真机器人。');
  const resetIndex=taskOpt(selected).resetIndex;
  const preset=Number.isInteger(resetIndex)?tr(' · reset index ',' · 初态序号 ')+resetIndex:'';
  const handInfo=packaged(selected)?taskOpt(selected).robot+' · '+tr('Fixed layout, seed ','固定布局，种子 ')+taskOpt(selected).seed+preset:p.embedded?'':tr('The top Arm selector currently targets the '+hand+' hand. You can change hands when needed.',
    '顶部操作臂当前为'+(hand==='left'?'左臂':'右臂')+'，需要时可以切换。');
  return [intro,(packaged(selected)?status.suite:'robo-panda')+' · '+status.title+' ('+selected+')',status.goal,handInfo,instructions(p),
    tr('Use only screenshots and visible mouse or keyboard controls. Keep this task and interface. Do not reset, reload, edit the scene, run code or use any API. When available, use small motions and close-up views to check alignment. Wait for feedback after each action. If blocked, report what you see.',
       '只看屏幕并使用鼠标或键盘。保持当前任务与界面，不重置、不刷新、不编辑场景、不运行代码或调用 API。先小幅移动确认方向，接近物体时用近景校准。每次操作后等画面更新。若无法继续，请说明可见的障碍。'),
    tr('When the goal is met and stable, click Finish, then Score attempt. Report the exact score, move count, time and any reason shown. Only 100/100 counts as success. Do not retry in the same attempt.',
       '目标达到并稳定后，点「结束并验收」，再点「确认验收」。报告页面显示的得分、操作次数、耗时和原因。只有 100/100 才算成功。本轮不要重试。')
  ].filter(Boolean).join('\n\n');
}
async function copyToClipboard(text,onFailure){
  try{await navigator.clipboard.writeText(text);return true}
  catch{onFailure?.();return false}
}
function preview(value=promptText(),fallback=false){
  openDialog('Skydive · '+findPanel(ui).name,status.title);
  const field=document.createElement('textarea');field.setAttribute('aria-label','Skydive prompt');field.value=value;
  $('body').append(field);
  const note=textBlock(tr('Paste into your own Skydive session with this tab in view.','将内容粘贴到你自己的 Skydive 会话，保持本窗口可见。'),'small');
  function select(){note.textContent=tr('Select the text and press ⌘C or Ctrl+C.','文字已选中，请按 ⌘C 或 Ctrl+C。');field.focus();field.select()}
  if(fallback)select();
  button(tr('Close','关闭'),closeDialog);
  button(tr('Copy prompt','复制 Prompt'),async()=>{
    if(await copyToClipboard(field.value,select)){closeDialog();toast(tr('Skydive prompt copied.','已复制 Skydive 提示词。'))}
  },true);
}
function guide(){
  const p=findPanel(ui);
  openDialog((packaged(selected)?status.suite:'robo-panda')+' · '+status.title,p.name);
  textBlock(status.goal);
  textBlock(instructions(p));
  if(!p.embedded&&!single(selected))textBlock(tr('Use Arm in the top bar to switch hands.','在顶部「操作臂」切换左右手。'));
  const src=document.createElement('a');src.href='https://github.com/'+p.source;
  src.textContent=p.source;src.target='_blank';src.rel='noopener noreferrer';$('body').append(src);
  if(packaged(selected)){
    const t=taskOpt(selected), link=document.createElement('a');
    link.href='https://github.com/'+t.source;link.textContent=t.suite+' · '+t.sourceVersion;link.target='_blank';link.rel='noopener';
    $('body').append(document.createTextNode(' · '),link);
  }
  const credits=document.createElement('a');credits.href='../credits.txt';
  credits.textContent=tr('Credits & licenses','来源与许可');credits.target='_blank';credits.rel='noopener';
  $('body').append(document.createTextNode(' · '),credits);
  button(tr('Preview prompt','查看提示词'),()=>preview());
  button(tr('Got it','知道了'),closeDialog,true);
}
function options(){
  readAttempts();
  openDialog('RoboUI',tr('My attempts','我的记录'));
  textBlock(tr('Scores are saved in this browser. Each run uses the standard layout. A link opens a fresh attempt with the same task and controls.',
    '成绩保存在当前浏览器。每次使用标准布局。分享链接会打开相同任务和控制界面的新回合。'),'small');
  if(!log.length)textBlock(tr('Finish a task to see its score here.','点「结束并验收」后可在这里查看得分。'));
  else{
    const runs=document.createElement('div');runs.className='runs';
    for(const r of log.slice(-100).reverse()){
      const row=document.createElement('div');row.className='run';
      const link=document.createElement('a');link.href=caseURL(r.task,r.start,r.arm==='right'?'right':'left',r.lang||lang);link.target='_blank';link.rel='noopener';
      link.textContent=(taskOpt(r.task)?.title||r.task)+' · '+findPanel(r.start).name+(r.panels?.length>1?' +'+(r.panels.length-1):'');
      const score=document.createElement('b');score.textContent=r.score+'/100'+(r.pastTimeLimit?tr(' · practice',' · 延长练习'):'');
      const time=document.createElement('time');time.textContent=new Date(r.date).toLocaleDateString();
      row.append(link,time,score);runs.append(row);
    }
    $('body').append(runs);
  }
  const links=document.createElement('div');links.className='linkrow';
  for(const [label,url] of [[tr('Article','文章'),tr('../','../?lang=zh')],[tr('Test matrix','测试矩阵'),'cases.csv'],['Claude','../claude.md'],[tr('Credits & licenses','来源与许可'),'../credits.txt']]){
    const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener';links.append(a);
  }
  $('body').append(links);
  if(log.length)button(tr('Export all','导出全部'),()=>download(log,'roboui-results.json'));
  if(status)button(tr('Copy link','复制链接'),async()=>{
    if(await copyToClipboard(caseURL(),()=>{
      const area=document.createElement('textarea');area.rows=2;area.style.height='68px';area.value=caseURL();$('body').append(area);area.select();
    })){closeDialog();toast(tr('Link copied.','已复制链接。'))}
  },true);
}
$('dismiss').onclick=closeDialog;
$('suite').onchange=e=>confirmChange('start',suites[e.target.value][1]);
$('find-task').onclick=findTask;
$('task').onchange=e=>confirmChange('start',e.target.value);
$('panel').onchange=e=>change('switch',e.target.value);
$('side').onchange=e=>change('switch',ui,selected,e.target.value);
$('copy').onclick=async()=>{
  const value=promptText();
  if(await copyToClipboard(value,()=>preview(value,true)))toast(tr('Prompt copied. Paste it into Skydive.','已复制，可粘贴给 Skydive。'));
};
$('inspect').onclick=()=>preview();
$('guide').onclick=$('goal').onclick=guide;
$('reset').onclick=()=>confirmChange('reset');
$('finish').onclick=()=>ended?showResult(true):review();
$('more').onclick=options;
$('retry').onclick=()=>location.assign(caseURL());
$('restore').onclick=()=>change('switch','rp-xyz');
$('language').onclick=()=>{
  const go=()=>location.assign(caseURL(selected,ui,hand,tr('zh','en')));
  if(!status?.moves||ended)return go();
  openDialog('RoboUI',tr('Switch language?','切换语言？'));
  textBlock(tr('Switching language reloads the task from the beginning.','切换语言会从头开始当前任务。'));
  button(tr('Cancel','取消'),closeDialog);button(tr('Restart in Chinese','用英文重新开始'),go,true);
};
applyLocale();
window.addEventListener('resize',sizeStage);
new ResizeObserver(sizeStage).observe($('stage'));
boot();
