(() => {
  if (window.__filmNotesInjected) return;
  window.__filmNotesInjected = true;
  const VERSION = '0.10.0';
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60;
    return (h ? h+':' : '') + String(m).padStart(2,'0') + ':' + String(x).padStart(2,'0'); };
  const pageKey = () => { const q = new URLSearchParams(location.search);
    const id = q.get('v') || q.get('p') || q.get('bvid') || '';
    return 'fn:' + location.origin + location.pathname + (id ? '?' + id : ''); };
  const getVideo = () => [...document.querySelectorAll('video')]
    .sort((a,b) => b.clientWidth*b.clientHeight - a.clientWidth*a.clientHeight)[0] || null;
  const esc = s => String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // ---------- 分类 ----------
  const CATS = [
    ['服装', /穿搭|服装|衣服|大衣|外套|裙|围巾|鞋|帽|造型|look/i],
    ['光影', /光影|光线|打光|逆光|侧光|阴影|明暗|影调|光源/],
    ['构图', /构图|机位|镜头|景别|特写|全景|中景|三分|对称|留白|角度/],
    ['色彩', /颜色|色彩|配色|色调|色卡|红|蓝|绿|黄|橙|紫|粉/],
    ['台词', /台词|这句|说得|对白|金句/],
    ['情绪', /哭|笑|难过|开心|痛苦|感动|害怕|紧张|治愈|孤独|喜欢|讨厌|心疼|崩溃|温暖/],
  ];
  const classify = t => { for (const [c, re] of CATS) if (re.test(t)) return c; return '感受'; };
  const classifyAll = t => { const hit = CATS.filter(([,re]) => re.test(t)).map(([c]) => c);
    return hit.length ? hit : ['感受']; };

  // ---------- 截图 + 色卡 ----------
  function captureFrame(video) {
    try {
      if (!video || !video.videoWidth) return null;
      const w = 480, h = Math.round(480 * video.videoHeight / video.videoWidth);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'); ctx.drawImage(video, 0, 0, w, h);
      const img = cv.toDataURL('image/jpeg', 0.72); // DRM/跨域污染时抛错
      // 色卡：采样量化取6色
      const data = ctx.getImageData(0, 0, w, h).data, buckets = {};
      for (let i = 0; i < data.length; i += 16) {
        const r = data[i]>>5, g = data[i+1]>>5, b = data[i+2]>>5, k = r+','+g+','+b;
        (buckets[k] = buckets[k] || {n:0,r:0,g:0,b:0}); const bk = buckets[k];
        bk.n++; bk.r += data[i]; bk.g += data[i+1]; bk.b += data[i+2];
      }
      const palette = Object.values(buckets).sort((a,b)=>b.n-a.n).slice(0,6).map(bk => {
        const hex = [bk.r/bk.n, bk.g/bk.n, bk.b/bk.n].map(v => Math.round(v).toString(16).padStart(2,'0')).join('');
        return '#' + hex.toUpperCase();
      });
      // 明暗/冷暖粗分析
      let lum = 0, warm = 0, cnt = 0;
      for (let i = 0; i < data.length; i += 64) { lum += .299*data[i]+.587*data[i+1]+.114*data[i+2]; warm += data[i]-data[i+2]; cnt++; }
      lum /= cnt; warm /= cnt;
      const light = (lum < 70 ? '低调暗部' : lum > 170 ? '高调明亮' : '中间调') + ' · ' + (warm > 18 ? '偏暖' : warm < -18 ? '偏冷' : '冷暖均衡');
      return { img, palette, light };
    } catch (e) { return null; }
  }

  // ---------- UI ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;font-family:-apple-system,"PingFang SC",sans-serif';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    *{box-sizing:border-box} button{cursor:pointer;border:1px solid #d8d2c8;background:#fffdf8;color:#33302a;border-radius:999px;padding:6px 12px;font-size:13px}
    button:hover{background:#f3eee4} button.on{background:#33302a;color:#fffdf8;border-color:#33302a;box-shadow:0 0 0 3px rgba(154,91,46,.45);transform:scale(1.12)}
    .bar button{transition:all .15s}
    .mode{font-size:11px;font-weight:600;color:#9a5b2e;text-align:center;min-height:15px}
    .livedot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#c0392b;margin-right:4px;animation:pl 1.1s infinite}
    @keyframes pl{0%,100%{opacity:1}50%{opacity:.25}}
    .flash{position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .45s;z-index:5}
    .bar{display:flex;flex-direction:column;gap:6px;background:rgba(255,253,248,.94);border:1px solid #ddd6ca;border-radius:999px;padding:8px 6px;box-shadow:0 6px 24px rgba(0,0,0,.18);align-items:center;cursor:grab}
    .bar button{width:38px;height:38px;border-radius:50%;padding:0;font-size:16px;display:flex;align-items:center;justify-content:center}
    .bar .meta{font-size:10px;color:#8a8172;text-align:center;line-height:1.5;font-variant-numeric:tabular-nums}
    .panel{display:none;width:380px;min-width:280px;max-width:94vw;height:560px;max-height:88vh;resize:both;overflow:hidden;flex-direction:column;background:rgba(255,253,248,.98);border:1px solid #ddd6ca;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.22);color:#33302a}
    .panel.open{display:flex}
    .head{display:flex;justify-content:space-between;align-items:center;padding:12px 14px 8px;cursor:move}
    .title{font-size:14px;font-weight:600}.time{font-variant-numeric:tabular-nums;color:#8a8172;font-size:13px}
    .tabs{display:flex;gap:6px;padding:0 14px 10px}
    .body{overflow:auto;padding:0 14px 14px;flex:1}
    textarea{width:100%;min-height:60px;resize:vertical;border:1px solid #ddd6ca;border-radius:10px;padding:9px;font:14px/1.5 inherit;background:#fff;color:#33302a}
    .row{display:flex;gap:8px;margin-top:9px;flex-wrap:wrap;align-items:center}
    .primary{background:#33302a;color:#fffdf8;border-color:#33302a}
    .note{border-top:1px solid #eee7da;padding:9px 0;font-size:13px;line-height:1.55}
    .note b{color:#9a5b2e;cursor:pointer;font-variant-numeric:tabular-nums;margin-right:7px}
    .tag{font-size:11px;background:#f3eee4;border-radius:999px;padding:1px 8px;color:#8a6d3b;margin-right:6px}
    .del{float:right;border:none;background:none;color:#b3aa9c;padding:0 2px}
    .hint{font-size:12px;color:#a39a8b;margin-top:9px;line-height:1.6}
    .card{border:1px solid #eee7da;border-radius:12px;overflow:hidden;margin-bottom:12px;background:#fff}
    .shot{position:relative}.shot img{width:100%;display:block}
    .grid{position:absolute;inset:0;pointer-events:none;display:none}
    .grid div{position:absolute;background:rgba(255,255,255,.65)}
    .card .in{padding:10px 12px;font-size:13px;line-height:1.6}
    .pal{display:flex;gap:5px;margin:7px 0}.pal span{flex:1;height:26px;border-radius:6px;cursor:pointer;border:1px solid rgba(0,0,0,.06)}
    .filters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
    .filters button{padding:3px 10px;font-size:12px}
    input[type=range]{width:110px}
    .toast{position:fixed;right:70px;bottom:24px;left:auto;transform:none;left:50%;bottom:14px;transform:translateX(-50%);background:#33302a;color:#fffdf8;border-radius:999px;padding:5px 14px;font-size:12px;display:none;white-space:nowrap}
  </style>
  <div class="bar" id="bar">
    <button id="bPen" title="文字记录">✎</button>
    <button id="bMic" title="片刻的说（说一句）">🎙</button>
    <button id="bMur" title="碎碎念（持续记录）">碎</button>
    <button id="bRef" title="视觉参考文档">▦</button>
    <button id="bShot" title="一键留帧（先存画面，之后补写）">📸</button>
    <button id="bSeg" title="片段收藏：点一下记起点，再点记终点">⏺</button>
    <div class="mode" id="modeLabel"></div><div class="meta" id="meta">--:--<br>0 条</div>
  </div>
  <div class="panel" id="panel">
    <div class="head" id="head"><span class="title">观影片段笔记</span><span class="time" id="clock"></span>
      <span><button id="bMini">缩小</button></span></div>
    <div class="tabs">
      <button data-tab="notes" class="on">记录</button>
      <button data-tab="ref">▦ 视觉参考</button>
      <button data-tab="emo">情绪曲线</button>
    </div>
    <div class="body">
      <div id="tab-notes">
        <textarea id="input" placeholder="这一刻的感受…（Enter 记录，Shift+Enter 换行）"></textarea>
        <div class="row">
          <button class="primary" id="bSave">记录</button>
          <button id="bVoice">🎙 说一句</button>
          <button id="bMur2">碎碎念</button>
          <label style="font-size:12px;color:#8a8172">情绪 <input type="range" id="emoRange" min="-5" max="5" value="0"></label>
        </div>
        <div class="row">
          <button id="bExportMd">导出 Markdown</button>
          <button id="bExportHtml">导出参考文档</button>
          <button id="bCopy">复制给山楂</button>
        </div>
        <div id="list"></div>
        <div class="hint">Alt+N 打开面板 · Enter/空格落钉 · 点时间戳跳回片段 · 截图与色卡随记录自动生成（DRM 站点截不了帧时只存文字）</div>
      </div>
      <div id="tab-ref" style="display:none">
        <div class="filters" id="filters"></div>
        <div id="refList"></div>
      </div>
      <div id="tab-emo" style="display:none">
        <div id="emoChart"></div>
        <div class="hint">按影片时间排列的情绪落点，点圆点跳回片段。记录时拖动情绪滑杆，或之后在卡上改。</div>
      </div>
    </div>
    <div class="toast" id="toast"></div>
  </div>`;
  document.documentElement.appendChild(host);
  const $ = id => root.getElementById(id);
  const bar = $('bar'), panel = $('panel'), input = $('input');

  // ---------- 状态 ----------
  let notes = [], pinnedAt = null, wasPlaying = false, filter = '全部';
  const store = {
    load(cb) { try { chrome.storage.local.get([pageKey(), 'fn:ui'], r => { notes = r[pageKey()] || []; cb(r['fn:ui'] || {}); }); }
               catch(e) { cb({}); } },
    save() { try { chrome.storage.local.set({ [pageKey()]: notes }, () => {
      if (chrome.runtime.lastError) toast('⚠️ 保存失败：' + chrome.runtime.lastError.message); }); }
      catch(e) { toast('⚠️ 保存失败'); } },
    saveUi(ui) { try { chrome.storage.local.set({ 'fn:ui': ui }); } catch(e) {} }
  };
  function setMode(label, btnId) {
    $('modeLabel').innerHTML = label ? (btnId==='bMur' ? '<span class="livedot"></span>' : '') + label : '';
    ['bPen','bMic','bMur','bRef'].forEach(id => $(id).classList.toggle('on', id === btnId));
  }
  function shutter() {
    const f = document.createElement('div'); f.className = 'flash'; root.appendChild(f);
    requestAnimationFrame(() => { f.style.opacity = '.85';
      setTimeout(() => { f.style.opacity = '0'; setTimeout(() => f.remove(), 500); }, 60); });
  }
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.style.display = 'block';
    setTimeout(() => t.style.display = 'none', 1800); }

  // ---------- 渲染 ----------
  function render() {
    $('meta').innerHTML = fmt(getVideo()?.currentTime) + '<br>' + notes.length + ' 条';
    $('list').innerHTML = notes.map((n, i) => `
      <div class="note"><button class="del" data-del="${i}">×</button>
      <b data-seek="${n.t}">${fmt(n.t)}</b><span class="tag">${esc(n.cat||'感受')}</span>${esc(n.text)}
      <button class="del" data-edit="${i}">✎</button></div>`).join('') || '<div class="hint">还没有记录。</div>';
    const cats = ['全部', ...new Set(notes.map(n => n.cat || '感受'))];
    $('filters').innerHTML = cats.map(c => `<button data-f="${esc(c)}" class="${c===filter?'on':''}">${esc(c)}</button>`).join('');
    const shown = notes.filter(n => filter === '全部' || (n.cat||'感受') === filter);
    $('refList').innerHTML = shown.map(n => `
      <div class="card">
        ${n.shot ? `<div class="shot"><img src="${n.shot}"><div class="grid" data-grid></div></div>` : ''}
        <div class="in"><b data-seek="${n.t}" style="color:#9a5b2e;cursor:pointer">${fmt(n.t)}</b>
        <span class="tag">${esc(n.cat||'感受')}</span>${esc(n.text)}
        ${n.palette ? `<div class="pal">${n.palette.map(c=>`<span style="background:${c}" title="${c}" data-copy="${c}"></span>`).join('')}</div>
        <div style="color:#8a8172;font-size:12px">${esc(n.light||'')} · 点色块复制色号</div>` : '<div style="color:#a39a8b;font-size:12px">无截图（站点限制）</div>'}
        ${n.shot ? `<div class="row"><button data-gridbtn>构图参考线</button></div>` : ''}
        </div></div>`).join('') || '<div class="hint">记一条，这里自动生成参考卡。</div>';
    // 情绪曲线
    const pts = notes.filter(n => typeof n.emo === 'number');
    if (pts.length) {
      const maxT = Math.max(...pts.map(n => n.t), 60), W = 320, H = 120;
      const xy = pts.map(n => [20 + (W-40) * n.t / maxT, H/2 - n.emo * 10]);
      $('emoChart').innerHTML = `<svg width="100%" viewBox="0 0 ${W} ${H}">
        <line x1="20" y1="${H/2}" x2="${W-20}" y2="${H/2}" stroke="#ddd6ca"/>
        <polyline points="${xy.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#9a5b2e" stroke-width="2"/>
        ${pts.map((n,i)=>`<circle cx="${xy[i][0]}" cy="${xy[i][1]}" r="5" fill="#33302a" data-seek="${n.t}" style="cursor:pointer"><title>${fmt(n.t)} ${esc(n.text)}</title></circle>`).join('')}
      </svg>`;
    } else $('emoChart').innerHTML = '<div class="hint">还没有情绪落点。</div>';
  }

  // ---------- 记录 ----------
  function addNote(text, t) {
    text = (text || '').trim(); if (!text) return;
    const v = getVideo();
    const frame = (pendingFrame && Math.abs((pendingAt ?? 0) - (t ?? v?.currentTime ?? 0)) < 15) ? pendingFrame : captureFrame(v);
    notes.push({ t: t ?? v?.currentTime ?? 0, text, cat: classify(text),
      emo: Number($('emoRange').value), tags: classifyAll(text), shot: frame?.img || null,
      palette: frame?.palette || null, light: frame?.light || null, at: Date.now() });
    notes.sort((a,b) => a.t - b.t);
    store.save(); render(); $('emoRange').value = 0;
    if (frame) { shutter(); toast('📸 已截图钉在 ' + fmt(t ?? v?.currentTime) + ' · ' + classify(text)); }
    else toast('已钉在 ' + fmt(t ?? v?.currentTime) + '（这站截不了图）');
  }
  function openPanel(tab) {
    const v = getVideo();
    pinnedAt = v?.currentTime ?? 0; wasPlaying = v && !v.paused;
    if (v && wasPlaying) v.pause();
    bar.style.display = 'none'; panel.classList.add('open');
    switchTab(tab || 'notes');
    $('clock').textContent = '钉在 ' + fmt(pinnedAt);
    input.focus(); render();
  }
  function closePanel(resume = true) { if (!murmurOn) setMode('','');
    panel.classList.remove('open'); bar.style.display = 'flex';
    const v = getVideo(); if (resume && wasPlaying && v) v.play();
  }
  function switchTab(tab) {
    root.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    ['notes','ref','emo'].forEach(t => $('tab-'+t).style.display = t === tab ? '' : 'none');
    render();
  }
  root.querySelectorAll('.tabs button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

  // ---------- 语音 ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, murmurOn = false, pendingFrame = null, pendingAt = null, lastFinal = '', lastFinalAt = 0, interimTimer = null;
  function startRec(mode) {
    if (!SR) { toast('这个浏览器不支持语音识别'); return; }
    try { rec && rec.stop(); } catch(e) {} rec = null;
    rec = new SR(); rec.lang = 'zh-CN'; rec.continuous = mode === 'murmur'; rec.interimResults = true;
    rec.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i], txt = r[0].transcript.trim();
        if (!txt) continue;
        if (r.isFinal) {
          clearTimeout(interimTimer);
          if (txt === lastFinal && Date.now() - lastFinalAt < 4000) continue;
          lastFinal = txt; lastFinalAt = Date.now();
          addNote(txt);
          if (mode === 'once') { input.value = ''; closePanel(); }
        } else {
          input.value = txt;
          if (mode === 'murmur') { // 停顿2.5秒自动落钉
            clearTimeout(interimTimer);
            interimTimer = setTimeout(() => { if (input.value.trim()) { addNote(input.value); input.value=''; restartRec(mode); } }, 2500);
          }
        }
      }
    };
    rec.onend = () => { if (murmurOn && mode === 'murmur') restartRec(mode); };
    rec.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed')
        toast('麦克风没权限：点地址栏左侧图标→允许麦克风，再点一次碎');
      else if (e.error === 'no-speech') toast('没听见声音，靠近一点再说');
      else if (e.error !== 'aborted') toast('语音识别出错：' + e.error);
    };
    rec.onstart = () => { pendingFrame = captureFrame(getVideo()); pendingAt = getVideo()?.currentTime ?? null; setMode(mode === 'murmur' ? '碎碎念中' : '听你说一句…', mode === 'murmur' ? 'bMur' : 'bMic'); };
    try { rec.start(); } catch(e) {}
  }
  function restartRec(mode) { try { rec && rec.stop(); } catch(e) {} setTimeout(() => { if (murmurOn || mode==='once') startRec(mode); }, 250); }
  function stopRec() { murmurOn = false; clearTimeout(interimTimer); try { rec && rec.stop(); } catch(e) {} rec = null;
    $('bMur').classList.remove('on'); $('bMur2').classList.remove('on'); $('bMic').classList.remove('on'); }

  function toggleMurmur() {
    if (murmurOn) { stopRec(); setMode('',''); toast('碎碎念停了'); return; }
    murmurOn = true; setMode('碎碎念中','bMur'); $('bMur2').classList.add('on');
    toast('碎碎念记录中，再点一次停'); startRec('murmur');
  }

  // ---------- 事件 ----------
  $('bPen').onclick = () => { setMode('文字记录','bPen'); openPanel('notes'); };
  let segStart = null;
  $('bSeg').onclick = () => { const v = getVideo(); if (!v) return;
    if (segStart === null) { segStart = v.currentTime; $('bSeg').classList.add('on');
      setMode('片段记录中 ' + fmt(segStart) + ' 起','bSeg'); toast('片段起点 ' + fmt(segStart) + '，再点 ⏺ 收尾'); }
    else { const a = segStart, b = v.currentTime; segStart = null; $('bSeg').classList.remove('on'); setMode('','');
      addNote('片段 ' + fmt(a) + '–' + fmt(b) + '（待补写）', a); } };
  $('bShot').onclick = () => { pendingFrame = null; addNote('留帧（待补写）'); };
  $('bRef').onclick = () => { setMode('视觉参考','bRef'); openPanel('ref'); };
  $('bMic').onclick = () => { openPanel('notes'); $('bMic').classList.add('on'); startRec('once'); };
  $('bMur').onclick = toggleMurmur;
  $('bMur2').onclick = toggleMurmur;
  $('bVoice').onclick = () => startRec('once');
  $('bMini').onclick = () => closePanel();
  $('bSave').onclick = () => { addNote(input.value, pinnedAt); input.value = ''; closePanel(); };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('bSave').click(); }
    if (e.key === 'Escape') closePanel();
  });
  document.addEventListener('keydown', e => {
    if (e.altKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault();
      panel.classList.contains('open') ? closePanel() : openPanel('notes'); }
    // 语音/碎碎念中空格或Enter立即落钉（不在输入框打字时）
    if ((murmurOn || rec) && (e.key === ' ' || e.key === 'Enter') &&
        document.activeElement !== input && input.value.trim()) {
      e.preventDefault(); e.stopPropagation(); addNote(input.value); input.value = '';
    }
  }, true);
  root.addEventListener('click', e => {
    const t = e.target;
    if (t.dataset.seek !== undefined) { const v = getVideo(); if (v) { v.currentTime = Number(t.dataset.seek); v.play(); } }
    if (t.dataset.del !== undefined) { notes.splice(Number(t.dataset.del), 1); store.save(); render(); }
    if (t.dataset.edit !== undefined) { const i = Number(t.dataset.edit);
      const nt = prompt('修改这条记录', notes[i].text);
      if (nt !== null && nt.trim()) { notes[i].text = nt.trim(); notes[i].cat = classify(nt); store.save(); render(); } }
    if (t.dataset.f) { filter = t.dataset.f; render(); }
    if (t.dataset.copy) { navigator.clipboard?.writeText(t.dataset.copy); toast('已复制 ' + t.dataset.copy); }
    if (t.dataset.gridbtn !== undefined) {
      const g = t.closest('.card').querySelector('[data-grid]');
      const show = g.style.display !== 'block';
      g.style.display = show ? 'block' : 'none';
      if (show && !g.innerHTML) g.innerHTML =
        [33.3,66.6].map(p=>`<div style="left:${p}%;top:0;width:1px;height:100%"></div><div style="top:${p}%;left:0;height:1px;width:100%"></div>`).join('');
    }
  });

  // 拖动竖条/面板
  function drag(el, handle) {
    handle.addEventListener('pointerdown', e => {
      if (e.target.tagName === 'BUTTON') return;
      const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = ev => { host.style.left = (ev.clientX-dx)+'px'; host.style.top = (ev.clientY-dy)+'px';
        host.style.right = 'auto'; host.style.bottom = 'auto'; };
      const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
        store.saveUi({ left: host.style.left, top: host.style.top }); };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
  }
  drag(bar, bar); drag(panel, $('head'));

  // 全屏跟随
  document.addEventListener('fullscreenchange', () => {
    const fs = document.fullscreenElement;
    (fs || document.documentElement).appendChild(host);
  });

  // ---------- 导出 ----------
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  $('bExportMd').onclick = () => download('观影记录.md',
    '# ' + document.title + '\n' + location.href + '\n\n' +
    notes.map(n => `- **${fmt(n.t)}** [${n.cat||'感受'}] ${n.text}`).join('\n'), 'text/markdown');
  $('bExportHtml').onclick = () => download('视觉参考文档.html', `<!doctype html><meta charset="utf-8">
    <title>${esc(document.title)} · 视觉参考</title>
    <style>body{font-family:-apple-system,"PingFang SC",sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#33302a;background:#fffdf8}
    .card{border:1px solid #eee7da;border-radius:14px;overflow:hidden;margin:18px 0;background:#fff}.card img{width:100%}
    .in{padding:14px 18px;line-height:1.7}.pal{display:flex;gap:6px;margin:10px 0}.pal span{flex:1;height:34px;border-radius:8px}
    b{color:#9a5b2e}.tag{background:#f3eee4;border-radius:999px;padding:1px 10px;font-size:12px}</style>
    <h1>${esc(document.title)}</h1><p>${esc(location.href)}</p>` +
    notes.map(n => `<div class="card">${n.shot?`<img src="${n.shot}">`:''}<div class="in">
      <b>${fmt(n.t)}</b> <span class="tag">${esc(n.cat||'感受')}</span> ${esc(n.text)}
      ${n.palette?`<div class="pal">${n.palette.map(c=>`<span style="background:${c}" title="${c}"></span>`).join('')}</div>
      <div>${n.palette.join(' · ')}<br>${esc(n.light||'')}</div>`:''}</div></div>`).join(''), 'text/html');
  $('bCopy').onclick = () => {
    const v = getVideo(), now = v?.currentTime || 0;
    const near = notes.filter(n => Math.abs(n.t - now) < 600)
      .map(n => `${fmt(n.t)} ${n.text}`).join('\n');
    navigator.clipboard?.writeText(`我在看《${document.title}》到 ${fmt(now)}。\n我的感受：${input.value}\n附近记录：\n${near}\n${location.href}`);
    toast('已复制，粘贴给山楂');
  };

  // ---------- 启动 ----------
  store.load(ui => { if (ui.left) { host.style.left = ui.left; host.style.top = ui.top;
    host.style.right = 'auto'; host.style.bottom = 'auto'; } render(); });
  setInterval(() => { const v = getVideo();
    host.style.display = v ? '' : 'none';
    if (v && !panel.classList.contains('open'))
      $('meta').innerHTML = fmt(v.currentTime) + '<br>' + notes.length + ' 条';
  }, 1000);
  console.log('[观影片段笔记] v' + VERSION);
})();
