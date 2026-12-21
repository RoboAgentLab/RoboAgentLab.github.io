// A film can be watched continuously, scrubbed or entered at a particular task.
// The frame numbers refer to the published 24 fps edits, never the source clock.
(() => {
  'use strict';
  const root = document.querySelector('#recordings');
  if (!root) return;
  const all = selector => [...root.querySelectorAll(selector)];
  const video = root.querySelector('video');
  const banner = root.querySelector('.play-film');
  const strips = all('[data-chapters]');
  const tabs = all('[data-reel]');
  const entries = all('[data-chapter]');
  const notes = all('[data-notes]');
  const language = document.querySelector('.language');
  const zh = document.documentElement.lang.startsWith('zh');
  const label = (en, cn) => zh ? cn : en;
  const titles = {
    'side-by-side': label('Skydive with Jog and GraspDock', 'Skydive 操作 Jog 与 GraspDock'),
    tasks: label('Skydive on seven simulated hand tasks', 'Skydive 操作灵巧手的七项演示'),
  };
  let film = 'side-by-side', current = null, chapters = [];
  let sequence = 0, requested = 0, updateLocation = false;
  const at = chapter => Number(chapter.dataset.frame) / 24;
  const bar = root.querySelector('.transport');
  const playButton = bar.querySelector('.transport-play');
  const seekBar = bar.querySelector('input');
  const fullscreen = bar.querySelector('.expand-film');
  const playLabel = label('Play', '播放');
  const pauseLabel = label('Pause', '暂停');
  const minutes = seconds => Math.floor(seconds/60) + ':' + String(Math.floor(seconds%60)).padStart(2, '0');
  const displayTime = t => {
    const limit = Number(seekBar.max);
    seekBar.value = t;
    const now = minutes(t >= limit - .025 ? Math.round(limit) : Math.min(t, limit));
    const end = minutes(Math.round(limit));
    bar.querySelector('.timer').textContent = now;
    bar.querySelector('.duration').textContent = end;
    seekBar.style.setProperty('--played', Math.min(100, t / limit * 100) + '%');
    seekBar.setAttribute('aria-valuetext', now + ' / ' + end);
  };
  function playing() {
    const icon = playButton.querySelector('path');
    playButton.setAttribute('aria-label', video.paused ? playLabel : pauseLabel);
    icon.setAttribute('d', video.paused ? 'M6 3v18l15-9z' : 'M5 4h5v16H5zM14 4h5v16h-5z');
  }
  function fallback() {
    video.controls = true;
    bar.hidden = true;
    banner.hidden = true;
  }
  function toggle() {
    if (video.paused) video.play().catch(e => { if (e.name !== 'AbortError') fallback(); });
    else video.pause();
  }
  seekBar.setAttribute('aria-label', label('Video position','播放位置'));
  fullscreen.setAttribute('aria-label', label('Full screen','全屏播放'));
  playButton.setAttribute('aria-label', playLabel);
  playButton.addEventListener('click', toggle);
  video.addEventListener('click', () => { if (!video.controls) toggle(); });
  video.addEventListener('keydown', event => {
    if (!video.controls && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      toggle();
    }
  });
  fullscreen.hidden = !((video.requestFullscreen && document.fullscreenEnabled) || video.webkitEnterFullscreen);
  fullscreen.addEventListener('click', async () => {
    try {
      if (!video.readyState) toggle();
      if (video.requestFullscreen && document.fullscreenEnabled) await video.requestFullscreen();
      else video.webkitEnterFullscreen();
    } catch { fallback(); }
  });
  document.addEventListener('fullscreenchange', () => {
    if (!bar.hidden) video.controls = document.fullscreenElement === video;
  });
  video.addEventListener('webkitendfullscreen', () => { if (!bar.hidden) video.controls = false; });
  function scrub() {
    ++sequence;
    requested = 0;
    banner.hidden = true;
    const time = Number(seekBar.value);
    if (video.readyState < 1) video.preload = 'auto';
    video.currentTime = time;
    displayTime(time);
  }
  seekBar.addEventListener('input', scrub);
  video.addEventListener('play', playing);
  video.addEventListener('pause', playing);
  video.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(video.duration)) seekBar.max = video.duration;
    if (!requested) displayTime(video.currentTime);
  });
  video.addEventListener('timeupdate', () => {
    if (!requested) displayTime(video.currentTime);
  });
  video.addEventListener('error', fallback);
  video.tabIndex = 0;
  video.controls = false;
  bar.hidden = false;
  function select(button) {
    if (current === button) return;
    current = button;
    const key = button.dataset.chapter;
    for (const other of entries) other.setAttribute('aria-pressed', String(other === button));
    for (const note of notes) note.hidden = note.dataset.notes !== key;
    if (updateLocation && (!location.hash || /^#(watch-|recordings)/.test(location.hash))) {
      const hash = '#watch-' + key;
      if (location.hash !== hash) history.replaceState(history.state, '', hash);
      language.hash = hash;
    }
    const row = button.parentElement, list = row.parentElement;
    if (list.scrollWidth > list.clientWidth) {
      list.scrollLeft = row.offsetLeft - (list.clientWidth - row.offsetWidth) / 2;
    } else if (list.scrollHeight > list.clientHeight) {
      if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    }
  }
  function trackChapter() {
    if (requested || !video.readyState || video.seeking) return;
    const time = video.currentTime + 0.001;
    select(chapters.filter(chapter => at(chapter) <= time).pop() || chapters[0]);
  }
  function seek(button, play) {
    const token = ++sequence;
    const strip = button.closest('[data-chapters]');
    const next = strip.dataset.chapters;
    const changed = next !== film;
    if (changed) {
      video.pause();
      film = next;
      video.poster = 'demos/' + film + '.jpg';
      video.src = 'demos/' + film + '.mp4';
      video.querySelector('track').src = 'demos/' + film + '.vtt';
      video.setAttribute('aria-label', titles[film]);
      video.load();
      playing();
    }
    for (const list of strips) list.hidden = strip !== list;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.reel === film));
    chapters = [...strip.querySelectorAll('button')];
    select(button);
    const time = at(button);
    if (changed || !video.readyState) seekBar.max = film === 'tasks' ? 72.875 : 37.166667;
    displayTime(time);
    banner.hidden = play || time > 0 || !video.paused || video.currentTime > 0;
    banner.querySelector('.en').textContent = film === 'tasks' ? 'Watch demos' : 'Watch comparison';
    banner.querySelector('.cn').textContent = film === 'tasks' ? '观看演示' : '观看对照';
    banner.lastElementChild.textContent = film === 'tasks' ? '1:13' : '0:37';
    function position() {
      if (sequence !== token) return;
      requested = 0;
      if (Math.abs(video.currentTime - time) > .001) video.currentTime = time;
    }
    if (video.readyState >= 1 || time === 0) position();
    else {
      requested = token;
      video.addEventListener('loadedmetadata', position, {once:true});
      video.preload = 'metadata';
    }
    if (play) video.play().catch(e => {
      // Keep native controls usable on devices that require a second tap.
      if (sequence === token && e.name !== 'AbortError') fallback();
    });
  }
  function jump(button) {
    updateLocation = true;
    if (location.hash !== '#watch-' + button.dataset.chapter) {
      history.replaceState(history.state, '', '#watch-' + button.dataset.chapter);
      language.hash = location.hash;
    }
    seek(button, true);
  }
  for (const button of entries) button.addEventListener('click', () => jump(button));
  for (const tab of tabs) tab.addEventListener('click', () => {
    if (film !== tab.dataset.reel) jump(root.querySelector('#film-' + tab.dataset.reel + ' button'));
  });
  banner.addEventListener('click', () => {
    playButton.focus({preventScroll:true});
    toggle();
  });
  video.addEventListener('timeupdate', trackChapter);
  video.addEventListener('seeked', trackChapter);
  video.addEventListener('play', () => { banner.hidden = true; });
  video.addEventListener('error', () => { banner.hidden = true; requested = 0; });
  for (const player of document.querySelectorAll('article video')) {
    player.addEventListener('play', () => {
      for (const other of document.querySelectorAll('article video')) if (other !== player) other.pause();
    });
  }
  const goTo = (button, play) => {
    updateLocation = true;
    seek(button, play);
    root.scrollIntoView({block:'start', behavior:'instant'});
  };
  const fromHash = () => entries.find(b => '#watch-' + b.dataset.chapter === location.hash);
  window.addEventListener('hashchange', () => {
    const target = fromHash();
    if (target) goTo(target, false);
    else updateLocation = false;
  });
  for (const a of document.querySelectorAll('[data-jump]')) a.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button) return;
    const target = entries.find(b => b.dataset.chapter === a.dataset.jump);
    if (!target) return;
    event.preventDefault();
    jump(target);
    root.scrollIntoView({block:'start', behavior:'instant'});
    video.focus({preventScroll:true});
  });
  root.querySelector('.playlist').hidden = false;
  root.classList.add('ready');
  if (fromHash()) goTo(fromHash(), false);
  else seek(entries[0], false);
})();
