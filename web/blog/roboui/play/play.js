import {controls} from './controls.js?v=4';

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
let tasks=[], engine, surface, enginePort, panelPort, lastPacket, status, latest;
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
const taskOpt=k=>tasks.find(t=>t.id===k);
const caseURL=(task=selected,method=ui,arm=hand,language=lang)=>{
  const href=new URL('./',location.href);
  href.search=new URLSearchParams({task,ui:method,arm,lang:language});
  return href.href;
};
function applyLocale(){
  document.documentElement.lang=tr('en','zh-CN');
  $('hands').href='../hand/?robot=revo&task=lift&lang='+lang;
  if(zh){
    document.querySelectorAll('[data-zh]').forEach(el=>el.textContent=el.dataset.zh);
    $('language').textContent='EN';$('back').href='../?lang=zh';
    $('language').title='Switch to English';
    $('inspect').title='预览 Skydive 提示词';$('more').title='结果与选项';
    $('back').title='返回文章';
  }
  for(const id of ['more','inspect','back','language'])$(id).setAttribute('aria-label',$(id).title);
  $('reset').setAttribute('aria-label',tr('Reset','重置'));
  const choices=Object.fromEntries(Object.entries(groupNames).map(([g,label])=>[
    label,controls.filter(c=>c.family===g).map(c=>[c.id,c.name])
  ]));
  list($('panel'),choices);
  $('panel').value=ui;
  $('side').value=hand;
}
function refreshTasks(){
  const groups={};
  for(const t of tasks){
    const label=t.suite==='robo-panda'?'robo-panda':t.suite+tr(' inspired',' 灵感任务');
    (groups[label]??=[]).push([t.id,t.title]);
  }
  list($('task'),groups);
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
  for(const id of ['panel','task','side','copy','inspect','reset','finish','guide','goal','language']){
    $(id).disabled=blocked || (ended&&!['task','reset','language','finish'].includes(id));
  }
  if(failure&&status){$('task').disabled=false;$('panel').disabled=false}
  $('task').value=selected;
  $('panel').value=ui;
  $('hand').hidden=!!findPanel(ui).embedded;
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
  $('loader').querySelector('strong').textContent=kind==='init'?tr('Preparing the workcell','正在准备双臂工作台'):findPanel(ui).name;
  $('loader').querySelector('small').textContent=kind==='init'?
    tr('First load is about 11 MB. Physics runs in this tab.','首次加载约 11 MB，仿真在本页运行。'):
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
  $('restore').hidden=!status||isNative(ui);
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
  surface=frame('surface','panels/'+ui+'.html'+new URL(import.meta.url).search,findPanel(ui).name);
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
  if(kind==='switch'&&method!==ui)historyOfPanels.push(method);
  if(kind!=='switch'){historyOfPanels=[method];attemptStart=method;startArm=arm;latest=null}
  ui=method;hand=arm;selected=task;
  closeDialog();lock(kind);cleanPanel();
  enginePort.postMessage({kind,panel:ui,task:selected,arm:hand});
}
function receive(event){
  const msg=event.data;
  if(msg.kind==='motion'){panelPort?.postMessage({motion:msg.rgb});return}
  if(msg.kind==='fatal'){fail(msg.message);return}
  if(msg.status)status=msg.status;
  if(msg.kind==='ready'){
    tasks=msg.catalog;
    const actual=taskOpt(selected);
    if(!actual)selected=taskOpt('lift')?.id||tasks[0].id;
    refreshTasks();attemptStart=ui;historyOfPanels=[ui];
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
      start:attemptStart,arm:startArm,lang,panels:[...historyOfPanels],goal:status.goal,
      level:'standard',url:caseURL(selected,attemptStart,startArm)};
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
  enginePort=e.ports[0];enginePort.onmessage=receive;
});
function boot(){
  lock('init');
  const params=new URLSearchParams({practice:'1',lang,task:selected,start:'1',level:'1',panel:ui==='rp-drag'?'drag':'xyz'});
  // Fragment settings keep the large engine cacheable across all case URLs.
  engine=frame('engine','sim.html'+new URL(import.meta.url).search+'#'+params,'robo-panda · MuJoCo');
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
  $('task').value=selected;
  openDialog(status.title,which==='reset'?tr('Reset this attempt?','重置本轮？'):tr('Switch task?','切换任务？'));
  textBlock(tr('The current attempt will be discarded. Choose Finish first if you want to keep its score.',
    '未验收的操作不会记分。要保留本轮结果，请先点「结束并验收」。'));
  button(tr('Cancel','取消'),closeDialog);button(which==='reset'?tr('Reset','确认重置'):tr('Switch task','确认切换'),fire,true);
}
function review(){
  openDialog(status.title,tr('Ready for scoring?','现在验收本轮？'));
  textBlock(status.goal);
  textBlock(tr('Wait until the motion you want to score has settled. The native robo-panda judge checks the simulation when you confirm.',
    '等待动作完成再确认。robo-panda 的原生判定会在你确认时读取当前仿真状态。'),'small');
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
  button(tr('Next task','下一任务'),()=>change('start',ui,tasks[(status.index+1)%tasks.length].id,'left'),true);
}
function download(rows,name){
  const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function instructions(p){
  return ui==='butler'&&selected==='dual-lift'?tr(
    'Click the top of the active arm’s handle, then the other handle in the same view. Click Pick both to lift together. Esc clears both points. Keep holding the tray when you submit.',
    '先点当前臂一侧把手的顶面，再点另一个把手，两次选点之间不要切臂。点击 Pick both 同步抬起，Esc 清除选点。提交时保持夹紧。'):p[lang];
}
function promptText(){
  const p=findPanel(ui);
  const intro=tr('Operate only the simulated robot in this RoboAgentLab tab using the visible '+p.name+' UI.',
    '仅在当前 RoboAgentLab 网页内，通过可见的 '+p.name+' 界面操作仿真机器人。');
  const handInfo=p.embedded?'':tr('The top Arm selector currently targets the '+hand+' hand. You can change hands when needed.',
    '顶部操作臂当前为'+(hand==='left'?'左臂':'右臂')+'，需要时可以切换。');
  return [intro,'robo-panda · '+status.title+' ('+selected+')',status.goal,handInfo,instructions(p),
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
  openDialog('robo-panda · '+status.title,p.name);
  textBlock(status.goal);
  textBlock(instructions(p));
  if(!p.embedded)textBlock(tr('Use Arm in the top bar to switch hands.','在顶部「操作臂」切换左右手。'));
  const src=document.createElement('a');src.href='https://github.com/'+p.source;
  src.textContent=p.source;src.target='_blank';src.rel='noopener noreferrer';$('body').append(src);
  const credits=document.createElement('a');credits.href='../credits.txt';
  credits.textContent=tr('Credits & licenses','来源与许可');credits.target='_blank';credits.rel='noopener';
  $('body').append(document.createTextNode(' · '),credits);
  button(tr('Preview prompt','查看提示词'),()=>preview());
  button(tr('Got it','知道了'),closeDialog,true);
}
function options(){
  readAttempts();
  openDialog('RoboUI · robo-panda',tr('My attempts','我的记录'));
  textBlock(tr('Scores are saved in this browser. Each run uses the standard layout. A link opens a fresh attempt with the same task and controls.',
    '成绩保存在当前浏览器。每次使用标准布局。分享链接会打开相同任务和控制界面的新回合。'),'small');
  if(!log.length)textBlock(tr('Finish a task to see its score here.','点「结束并验收」后可在这里查看得分。'));
  else{
    const runs=document.createElement('div');runs.className='runs';
    for(const r of log.slice(-100).reverse()){
      const row=document.createElement('div');row.className='run';
      const link=document.createElement('a');link.href=caseURL(r.task,r.start,r.arm==='right'?'right':'left',r.lang||lang);link.target='_blank';link.rel='noopener';
      link.textContent=(taskOpt(r.task)?.title||r.task)+' · '+findPanel(r.start).name+(r.panels?.length>1?' +'+(r.panels.length-1):'');
      const score=document.createElement('b');score.textContent=r.score+'/100';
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
$('retry').onclick=()=>location.reload();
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
