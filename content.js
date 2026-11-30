(() => {
  if (window.__ttwLoaded) return;
  window.__ttwLoaded = true;

  const STORAGE_KEY = 'ttw_macro_data_v1';

  const state = {
    recording: false,
    playing: false,
    events: [],
    tailDelay: 0,
    lastTimestamp: 0,
    speed: 1,
    loopCount: 1,
    continuous: false,
    currentLoop: 0,
    stopRequested: false,
    panelVisible: false
  };

  let panel = null;
  let els = {};

  function loadSaved() {
    chrome.storage.local.get([STORAGE_KEY], (res) => {
      const data = res[STORAGE_KEY];
      if (!data) return;
      if (Array.isArray(data.events)) state.events = data.events;
      if (typeof data.tailDelay === 'number') state.tailDelay = data.tailDelay;
      if (typeof data.speed === 'number') state.speed = data.speed;
      if (typeof data.loopCount === 'number') state.loopCount = data.loopCount;
      if (typeof data.continuous === 'boolean') state.continuous = data.continuous;
      syncUI();
    });
  }

  function saveState() {
    chrome.storage.local.set({
      [STORAGE_KEY]: {
        events: state.events,
        tailDelay: state.tailDelay,
        speed: state.speed,
        loopCount: state.loopCount,
        continuous: state.continuous
      }
    });
  }

  function showRipple(x, y, type) {
    const dot = document.createElement('div');
    dot.className = 'ttw-ripple ' + type;
    dot.style.left = x + 'px';
    dot.style.top = y + 'px';
    document.documentElement.appendChild(dot);
    setTimeout(() => dot.remove(), 480);
  }

  function isInsidePanel(target) {
    return panel && target && panel.contains(target);
  }

  function onPageClick(e) {
    if (!state.recording) return;
    if (!e.isTrusted) return;
    if (isInsidePanel(e.target)) return;

    const now = performance.now();
    const delay = state.events.length === 0 ? 0 : Math.round(now - state.lastTimestamp);
    state.lastTimestamp = now;

    state.events.push({
      type: 'click',
      x: Math.round(e.clientX),
      y: Math.round(e.clientY),
      scrollX: Math.round(window.scrollX),
      scrollY: Math.round(window.scrollY),
      delay
    });

    showRipple(e.clientX, e.clientY, 'rec');
    saveState();
    syncUI();
  }

  function startRecording() {
    if (state.playing) stopPlayback();
    state.recording = true;
    state.events = [];
    state.tailDelay = 0;
    state.lastTimestamp = performance.now();
    saveState();
    syncUI();
  }

  function stopRecording() {
    if (state.recording && state.events.length > 0) {
      state.tailDelay = Math.max(0, Math.round(performance.now() - state.lastTimestamp));
    }
    state.recording = false;
    saveState();
    syncUI();
  }

  function toggleRecording() {
    if (state.recording) stopRecording();
    else startRecording();
  }

  function sleep(ms) {
    return new Promise((resolve) => {
      const step = 30;
      let elapsed = 0;
      if (ms <= 0) return resolve();
      const timer = setInterval(() => {
        elapsed += step;
        if (state.stopRequested || elapsed >= ms) {
          clearInterval(timer);
          resolve();
        }
      }, Math.min(step, ms));
    });
  }

  function triggerClickAt(x, y) {
    const prevPointerEvents = panel ? panel.style.pointerEvents : '';
    if (panel) panel.style.pointerEvents = 'none';
    const target = document.elementFromPoint(x, y);
    if (panel) panel.style.pointerEvents = prevPointerEvents;

    showRipple(x, y, 'play');
    if (!target) return;

    const common = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: 1
    };

    try {
      target.dispatchEvent(new PointerEvent('pointerdown', { ...common, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', common));
      target.dispatchEvent(new PointerEvent('pointerup', { ...common, pointerId: 1, pointerType: 'mouse', buttons: 0 }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...common, buttons: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...common, buttons: 0 }));
      if (typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
    } catch (err) {
      console.warn('[TinyTask Web] click dispatch error:', err);
    }
  }

  async function startPlayback() {
    if (state.recording) stopRecording();
    if (state.playing || state.events.length === 0) return;

    state.playing = true;
    state.stopRequested = false;
    state.currentLoop = 0;
    syncUI();

    const maxLoops = state.continuous ? Infinity : Math.max(1, Number(state.loopCount) || 1);

    while (!state.stopRequested && state.currentLoop < maxLoops) {
      state.currentLoop += 1;
      syncUI();

      for (let i = 0; i < state.events.length; i++) {
        if (state.stopRequested) break;
        const ev = state.events[i];
        if (i > 0 && ev.delay > 0) {
          const waitMs = Math.max(10, Math.round(ev.delay / Math.max(0.1, state.speed)));
          await sleep(waitMs);
        }
        if (state.stopRequested) break;
        triggerClickAt(ev.x, ev.y);
      }

      if (!state.stopRequested && state.currentLoop < maxLoops) {
        const roundGap = Math.max(50, Math.round((state.tailDelay || 0) / Math.max(0.1, state.speed)));
        await sleep(roundGap);
      }
    }

    state.playing = false;
    state.stopRequested = false;
    syncUI();
  }

  function stopPlayback() {
    if (!state.playing) return;
    state.stopRequested = true;
    syncUI();
  }

  function togglePlayback() {
    if (state.playing) stopPlayback();
    else startPlayback();
  }

  function clearEvents() {
    if (state.recording) stopRecording();
    if (state.playing) stopPlayback();
    state.events = [];
    state.tailDelay = 0;
    saveState();
    syncUI();
  }

  function exportJSON() {
    const payload = JSON.stringify({
      version: 1,
      speed: state.speed,
      loopCount: state.loopCount,
      continuous: state.continuous,
      tailDelay: state.tailDelay,
      events: state.events
    }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tinytask-macro.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (Array.isArray(data.events)) {
          state.events = data.events;
          state.tailDelay = typeof data.tailDelay === 'number' ? data.tailDelay : 0;
          if (typeof data.speed === 'number') state.speed = data.speed;
          if (typeof data.loopCount === 'number') state.loopCount = data.loopCount;
          if (typeof data.continuous === 'boolean') state.continuous = data.continuous;
          saveState();
          syncUI();
        }
      } catch (e) {
        alert('导入失败：JSON 格式无效');
      }
    };
    reader.readAsText(file);
  }

  function makeDraggable(container, handle) {
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    handle.addEventListener('mousedown', (e) => {
      if (e.target.id === 'ttw-close') return;
      dragging = true;
      const rect = container.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      container.style.right = 'auto';
      container.style.left = rect.left + 'px';
      container.style.top = rect.top + 'px';
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      container.style.left = Math.max(0, e.clientX - offsetX) + 'px';
      container.style.top = Math.max(0, e.clientY - offsetY) + 'px';
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  function createPanel() {
    if (panel) return;
    panel = document.createElement('div');
    panel.id = 'ttw-panel';
    panel.innerHTML = `
      <div id="ttw-header">
        <span>TinyTask Web</span>
        <button id="ttw-close" title="隐藏悬浮窗">×</button>
      </div>
      <div id="ttw-body">
        <div class="ttw-row">
          <button id="ttw-rec" class="ttw-btn">录制 (Alt+R)</button>
          <button id="ttw-play" class="ttw-btn">回放 (Alt+P)</button>
        </div>
        <div class="ttw-row">
          <span class="ttw-label">速度:</span>
          <select id="ttw-speed" class="ttw-select">
            <option value="0.5">0.5x</option>
            <option value="1">1x</option>
            <option value="2">2x</option>
            <option value="4">4x</option>
            <option value="8">8x</option>
            <option value="16">16x</option>
          </select>
          <span class="ttw-label">次数:</span>
          <input id="ttw-loop" class="ttw-input" type="number" min="1" max="99999" value="1" />
        </div>
        <div class="ttw-row">
          <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
            <input id="ttw-cont" type="checkbox" /> 无限循环
          </label>
        </div>
        <div class="ttw-row">
          <button id="ttw-clear" class="ttw-btn">清空</button>
          <button id="ttw-export" class="ttw-btn">导出</button>
          <button id="ttw-import-btn" class="ttw-btn">导入</button>
          <input id="ttw-import-file" type="file" accept=".json" style="display:none;" />
        </div>
        <div id="ttw-status">就绪 | 已录制 0 次点击 (Esc 紧急停止)</div>
      </div>
    `;

    document.documentElement.appendChild(panel);

    els = {
      header: panel.querySelector('#ttw-header'),
      close: panel.querySelector('#ttw-close'),
      rec: panel.querySelector('#ttw-rec'),
      play: panel.querySelector('#ttw-play'),
      speed: panel.querySelector('#ttw-speed'),
      loop: panel.querySelector('#ttw-loop'),
      cont: panel.querySelector('#ttw-cont'),
      clear: panel.querySelector('#ttw-clear'),
      exp: panel.querySelector('#ttw-export'),
      impBtn: panel.querySelector('#ttw-import-btn'),
      impFile: panel.querySelector('#ttw-import-file'),
      status: panel.querySelector('#ttw-status')
    };

    makeDraggable(panel, els.header);

    els.close.addEventListener('click', () => setPanelVisible(false));
    els.rec.addEventListener('click', toggleRecording);
    els.play.addEventListener('click', togglePlayback);
    els.clear.addEventListener('click', clearEvents);
    els.exp.addEventListener('click', exportJSON);
    els.impBtn.addEventListener('click', () => els.impFile.click());
    els.impFile.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        importJSON(e.target.files[0]);
        e.target.value = '';
      }
    });

    els.speed.addEventListener('change', () => {
      state.speed = Number(els.speed.value) || 1;
      saveState();
      syncUI();
    });

    els.loop.addEventListener('change', () => {
      state.loopCount = Math.max(1, Number(els.loop.value) || 1);
      saveState();
      syncUI();
    });

    els.cont.addEventListener('change', () => {
      state.continuous = els.cont.checked;
      saveState();
      syncUI();
    });

    syncUI();
  }

  function setPanelVisible(visible) {
    state.panelVisible = visible;
    if (visible) {
      createPanel();
      panel.style.display = 'block';
      syncUI();
    } else if (panel) {
      panel.style.display = 'none';
    }
  }

  function syncUI() {
    if (!panel) return;
    els.rec.textContent = state.recording ? '停止录制 (Alt+R)' : '录制 (Alt+R)';
    els.rec.classList.toggle('recording', state.recording);

    els.play.textContent = state.playing ? '停止回放 (Alt+P)' : '回放 (Alt+P)';
    els.play.classList.toggle('playing', state.playing);

    els.speed.value = String(state.speed);
    els.loop.value = String(state.loopCount);
    els.loop.disabled = state.continuous;
    els.cont.checked = state.continuous;

    if (state.recording) {
      els.status.textContent = `录制中... 已记录 ${state.events.length} 次点击 (Esc 停止)`;
    } else if (state.playing) {
      const totalStr = state.continuous ? '∞' : state.loopCount;
      els.status.textContent = `回放中... 第 ${state.currentLoop}/${totalStr} 轮 | ${state.speed}x (Esc 停止)`;
    } else {
      const gapSec = (state.tailDelay / 1000).toFixed(1);
      const gapText = state.events.length > 0 ? ` | 轮间停顿 ${gapSec}s` : '';
      els.status.textContent = `就绪 | 已录制 ${state.events.length} 次点击${gapText} (Esc 停止)`;
    }
  }

  document.addEventListener('click', onPageClick, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.recording) stopRecording();
      if (state.playing) stopPlayback();
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'r') {
        e.preventDefault();
        setPanelVisible(true);
        toggleRecording();
      } else if (k === 'p') {
        e.preventDefault();
        setPanelVisible(true);
        togglePlayback();
      }
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.action) return;
    if (msg.action === 'show_panel') {
      setPanelVisible(true);
      sendResponse({ ok: true });
    } else if (msg.action === 'toggle_record') {
      setPanelVisible(true);
      toggleRecording();
      sendResponse({ ok: true });
    } else if (msg.action === 'toggle_play') {
      setPanelVisible(true);
      togglePlayback();
      sendResponse({ ok: true });
    } else if (msg.action === 'get_state') {
      sendResponse({
        recording: state.recording,
        playing: state.playing,
        count: state.events.length,
        speed: state.speed,
        loopCount: state.loopCount,
        continuous: state.continuous
      });
    }
  });

  loadSaved();
})();
