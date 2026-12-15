// 테마 라이브러리 화면: 목록 · 상세(미리보기 9종, 댓글) · 등록 · 수정
//  - 본인 확인은 실명과 사번으로 한다. 운영체제는 지금 쓰는 PC 기준으로 자동으로 정해진다.
//  - 메신저 안에서 열렸을 때(/app)는 메신저의 테마 허브와 말을 주고받아 바로 적용 · 업데이트한다.
(function () {
  'use strict';
  var NAME = 'themeHubMyName';   // 다음에 다시 적지 않도록 이름만 이 브라우저에 기억한다 (사번은 기억하지 않는다)
  var $ = function (id) { return document.getElementById(id); };
  var grid = $('grid'), dlg = $('dlg'), form = $('form'), msg = $('msg'), detail = $('detail');
  var shown = [], filter = '', sort = 'hot', themes = [], editing = null, viewing = null, myPlatform = null, picked = null;
  var LABEL = { windows: 'Windows용', mac: 'Mac용' }, PC = { windows: 'Windows', mac: 'Mac' };
  var embedded = window.parent !== window;
  var app = null;                // 메신저가 알려 준 상태 { installed: { 테마 id: { rev, applied } } }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function day(iso) { var d = new Date(iso); return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0'); }
  function myName() { try { return localStorage.getItem(NAME) || ''; } catch (e) { return ''; } }
  function rememberName(v) { try { localStorage.setItem(NAME, v); } catch (e) { /* 저장 실패는 무시 */ } }
  var toastTimer = 0;
  function toast(text) { var t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200); }
  // 보기 전용 정적 페이지(<html data-static>, tools/build_site.py 가 만든다): 서버 없이 data/ 아래 파일만 읽는다.
  // 테마 등록 · 댓글은 없고, 받기 버튼은 data-dmg 에 적힌 주소의 설치 파일로 이어진다.
  var STATIC = document.documentElement.hasAttribute('data-static'), DMG = document.documentElement.getAttribute('data-dmg') || '',
      REQUEST = document.documentElement.getAttribute('data-request') || '';
  async function staticApi(method, url) {
    var m;
    if (method === 'GET' && url === '/hub/me') return { platform: /Windows/i.test(navigator.userAgent) ? 'windows' : 'mac' };
    if (method === 'GET' && url === '/hub/themes') return (await fetch('data/themes.json')).json();
    if (method === 'GET' && (m = url.match(/^\/hub\/themes\/([a-z0-9]+)\/css$/))) return (await fetch('data/css-' + m[1] + '.json')).json();
    if (method === 'GET' && /\/comments$/.test(url)) return { comments: [] };
    throw new Error('보기 전용 페이지에서는 할 수 없습니다.');
  }
  async function api(method, url, body) {
    if (STATIC) return staticApi(method, url);
    var res = await fetch(url, { method: method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    var data = {};
    try { data = await res.json(); } catch (e) { /* 본문 없음 */ }
    if (!res.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
    return data;
  }

  // ── 미리보기 화면 ────────────────────────────────────────
  // 가상의 내용으로 채운 메신저 화면에 테마의 모양(CSS)을 입혀 그림처럼 보여 준다. 화면 안에서는 코드가 돌지 않는다.
  var pvData = null, cssCache = {};
  function loadPv() { return pvData || (pvData = fetch('preview/screens.json').then(function (r) { if (!r.ok) throw new Error('미리보기 자료가 없습니다.'); return r.json(); })); }
  function themeCss(t) { return cssCache[t.id + ':' + t.rev] || (cssCache[t.id + ':' + t.rev] = api('GET', '/hub/themes/' + t.id + '/css')); }
  function attr(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function safeCss(s) { return String(s).replace(/<\//g, '<\\/'); }
  function doc(pv, snap, css, features) {
    var s = pv.snaps[snap];
    return '<!doctype html><html class="' + attr(s.html) + '"><head><meta charset="utf-8"><style>' + safeCss(pv.css) + (features ? safeCss(pv.featuresCss) : '') +
      '</style><style>html,body{overflow:hidden!important;width:' + pv.w + 'px;height:' + pv.h + 'px}*{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}</style>' +
      '<style id="theme-css">' + safeCss(css) + '</style></head><body class="' + attr(s.body) + '">' + s.markup + '</body></html>';
  }
  var sizer = new ResizeObserver(function (list) { list.forEach(function (e) { fit(e.target); }); });
  function fit(tile) {
    var f = tile.querySelector('iframe'), c = tile._clip; if (!f || !c) return;
    var k = tile.clientWidth / c[2];
    f.style.transform = 'scale(' + k + ') translate(' + (-c[0]) + 'px,' + (-c[1]) + 'px)';
  }
  var lazy = new IntersectionObserver(function (list) {
    list.forEach(function (e) { if (e.isIntersecting && e.target._fill) { var fn = e.target._fill; e.target._fill = null; lazy.unobserve(e.target); fn(); } });
  }, { rootMargin: '200px' });
  // 화면 하나. getCss 는 { css, features } 를 주는 약속(Promise)을 돌려준다.
  function tile(pv, screen, getCss, onClick) {
    var t = el('div', 'pv-tile');
    t._clip = screen.clip;
    t.style.aspectRatio = screen.clip[2] + ' / ' + screen.clip[3];
    t._fill = function () {
      getCss().then(function (c) {
        var f = document.createElement('iframe');
        f.setAttribute('sandbox', ''); f.setAttribute('tabindex', '-1'); f.setAttribute('aria-hidden', 'true'); f.title = screen.title;
        f.width = pv.w; f.height = pv.h; f.style.width = pv.w + 'px'; f.style.height = pv.h + 'px';
        f.srcdoc = doc(pv, screen.snap, c.css, c.features);
        t.insertBefore(f, t.firstChild); fit(t);
      }).catch(function () { t.appendChild(el('div', 'pv-wait', '미리보기를 만들지 못했습니다.')); });
    };
    t.appendChild(el('span', 'cap', screen.title));
    var sh = el('div', 'shield'); if (onClick) sh.addEventListener('click', onClick); t.appendChild(sh);
    sizer.observe(t); lazy.observe(t);
    return t;
  }
  // 3×3 미리보기. 화면을 누르면 크게 본다.
  function gallery(box, getCss) {
    box.textContent = ''; box.appendChild(el('div', 'pv-wait', '미리보기를 준비하고 있습니다…'));
    return loadPv().then(function (pv) {
      box.textContent = '';
      var g = el('div', 'pv-grid');
      pv.screens.forEach(function (s) { g.appendChild(tile(pv, s, getCss, function () { zoom(pv, s, getCss); })); });
      box.appendChild(g);
    }).catch(function (e) { box.textContent = ''; box.appendChild(el('div', 'pv-wait', e.message)); });
  }
  var zs = null;                 // 크게 보고 있는 화면 { pv, i, getCss }
  function zoomShow() {
    var box = $('zoomIn'), s = zs.pv.screens[zs.i];
    box.textContent = '';
    var big = tile(zs.pv, s, zs.getCss, function () { $('zoom').close(); });
    // 세로로 긴 화면도 창 안에 다 들어오고 아래 이동 버튼이 보이도록 폭을 줄인다
    big.style.width = 'min(100%, calc((100vh - 130px) * ' + (s.clip[2] / s.clip[3]).toFixed(4) + '))'; big.style.margin = '0 auto';
    box.appendChild(big);
    $('zCount').textContent = s.title + '  ' + (zs.i + 1) + ' / ' + zs.pv.screens.length;
  }
  function zoomStep(d) { if (!zs) return; var n = zs.pv.screens.length; zs.i = (zs.i + d + n) % n; zoomShow(); }
  function zoom(pv, screen, getCss) {
    zs = { pv: pv, i: Math.max(pv.screens.indexOf(screen), 0), getCss: getCss };
    zoomShow();
    if (!$('zoom').open) $('zoom').showModal();
  }
  $('zPrev').addEventListener('click', function () { zoomStep(-1); });
  $('zNext').addEventListener('click', function () { zoomStep(1); });
  $('zoom').addEventListener('close', function () { zs = null; $('zoomIn').textContent = ''; });
  // 창 바깥(어두운 부분)을 누르면 창을 닫는다. 창 안에서 누르기 시작해 바깥에서 뗀 경우(글자 끌어 고르기)는 닫지 않는다.
  // Mac 설치 안내: guide-mac.html 의 꾸밈(#gcss)과 본문(#guide)을 가져다 창에 넣는다. 한 번 가져오면 다시 받지 않는다.
  var guideReady = null;
  function openGuide() {
    if (!guideReady) guideReady = fetch('guide-mac.html').then(function (r) { if (!r.ok) throw new Error('http'); return r.text(); }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html'), css = doc.getElementById('gcss'), body = doc.getElementById('guide');
      if (!css || !body) throw new Error('shape');
      var st = document.createElement('style'); st.textContent = css.textContent; document.head.appendChild(st);
      $('guideIn').appendChild(document.importNode(body, true));
    });
    guideReady.then(function () { if (!$('guideDlg').open) $('guideDlg').showModal(); $('guideDlg').scrollTop = 0; })
      .catch(function () { guideReady = null; window.open('guide-mac.html', '_blank', 'noopener'); });
  }
  document.querySelectorAll('[data-guide]').forEach(function (b) { b.addEventListener('click', openGuide); });
  $('gClose').addEventListener('click', function () { $('guideDlg').close(); });
  ['zoom', 'detail', 'dlg', 'guideDlg'].forEach(function (id) {
    var d = $(id), downOutside = false;
    d.addEventListener('mousedown', function (e) { downOutside = e.target === d; });
    d.addEventListener('click', function (e) { if (e.target === d && downOutside) d.close(); downOutside = false; });
  });

  // ── 메신저와 주고받기 (메신저 안에서 열렸을 때만) ─────────
  function send(type, more) { if (embedded) window.parent.postMessage(Object.assign({ rtHub: type }, more || {}), '*'); }
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.rtHub !== 'state') return;
    app = e.data;
    if (app.note) toast(app.note);
    render(); if (viewing) fillActions(viewing);
  });
  function stateOf(t) {          // '' | 'installed' | 'applied' | 'update'
    if (!app || !app.installed) return '';
    var s = t.official ? (app.packs || {})[t.pack] : app.installed[t.id]; if (!s) return '';
    if (!t.official && s.rev < t.rev) return 'update';
    return s.applied ? 'applied' : 'installed';
  }

  // ── 목록 ─────────────────────────────────────────────────
  function badges(h, t) {
    h.appendChild(el('span', 'badge ' + t.platform, LABEL[t.platform] || t.platform));
    if (t.official) h.appendChild(el('span', 'badge official', '기본 제공'));
    var s = stateOf(t);
    if (s === 'applied') h.appendChild(el('span', 'badge on', '적용 중'));
    else if (s === 'update') h.appendChild(el('span', 'badge up', '업데이트 있음'));
    else if (s === 'installed' && !t.official) h.appendChild(el('span', 'badge', '받음'));
  }
  function metaText(t) { if (STATIC) return '만든 사람 ' + t.author + ' · ' + day(t.updatedAt);
    return '만든 사람 ' + t.author + ' · ' + day(t.updatedAt) + ' · ' + t.rev + '번째 판 · 다운로드 ' + t.downloads + '회 · 댓글 ' + t.comments + '개'; }
  function card(t, pv) {
    var c = el('div', 'card');
    if (pv) { var tl = tile(pv, pv.screens[0], function () { return themeCss(t); }); c.appendChild(tl); cycle(c, tl, pv, function () { return themeCss(t); }); }
    var info = el('div', 'info');
    var h = el('h3', null, t.name); badges(h, t); info.appendChild(h);
    info.appendChild(el('div', 'desc', t.desc || ''));
    info.appendChild(el('div', 'meta', STATIC ? t.author : t.author + ' · 다운로드 ' + t.downloads + ' · 댓글 ' + t.comments));
    c.appendChild(info);
    c.addEventListener('click', function () { openDetail(t); });
    return c;
  }
  // 카드에 마우스를 올리고 있으면 9가지 화면을 차례로 넘겨 보여 준다. 화면은 처음 보일 때 만들어 두고 다시 쓴다.
  function cycle(cardEl, tl, pv, getCss) {
    var n = pv.screens.length, i = 0, wait = 0, timer = 0, frames = {}, cap = tl.querySelector('.cap'), dots = el('div', 'pv-dots');
    pv.screens.forEach(function () { dots.appendChild(el('i')); });
    tl.insertBefore(dots, cap);
    function mark() {
      cap.textContent = pv.screens[i].title;
      Array.prototype.forEach.call(dots.children, function (x, k) { x.className = k === i ? 'on' : ''; });
      Object.keys(frames).forEach(function (k) { frames[k].style.opacity = +k === i ? '1' : '0'; });
    }
    function show(k) {
      i = k; mark();
      if (i === 0 || frames[i]) return;
      var idx = i, s = pv.screens[idx];
      getCss().then(function (css) {
        if (frames[idx]) return;
        var f = document.createElement('iframe');
        f.className = 'alt'; f.setAttribute('sandbox', ''); f.setAttribute('tabindex', '-1'); f.setAttribute('aria-hidden', 'true');
        f.width = pv.w; f.height = pv.h; f.style.width = pv.w + 'px'; f.style.height = pv.h + 'px';
        // 카드의 그림 칸을 꽉 채우도록 그 화면의 한가운데를 맞춘다
        var W = tl.clientWidth, H = tl.clientHeight, z = Math.max(W / s.clip[2], H / s.clip[3]);
        var x = Math.min(Math.max(s.clip[0] + (s.clip[2] - W / z) / 2, 0), Math.max(pv.w - W / z, 0));
        var y = Math.min(Math.max(s.clip[1] + (s.clip[3] - H / z) / 2, 0), Math.max(pv.h - H / z, 0));
        f.style.transform = 'scale(' + z + ') translate(' + (-x) + 'px,' + (-y) + 'px)';
        f.srcdoc = doc(pv, s.snap, css.css, css.features);
        frames[idx] = f; tl.insertBefore(f, dots);
        f.addEventListener('load', mark);
      }).catch(function () {});
    }
    function stop() { clearTimeout(wait); clearInterval(timer); wait = timer = 0; }
    cardEl.addEventListener('mouseenter', function () {
      stop();
      wait = setTimeout(function () { show(1); timer = setInterval(function () { show((i + 1) % n); }, 1500); }, 450);
    });
    cardEl.addEventListener('mouseleave', function () { stop(); show(0); });
    mark();
  }
  // 숫자가 바뀌면 0.6초 동안 세어 올라가며 바뀐다
  function countTo(e, n) {
    if (e._n === n) return;
    var from = e._n || 0, t0 = performance.now(); e._n = n;
    (function tick(now) {
      var k = Math.min((now - t0) / 600, 1);
      e.textContent = String(Math.round(from + (n - from) * (1 - Math.pow(1 - k, 3)))).padStart(2, '0');
      if (k < 1 && e._n === n) requestAnimationFrame(tick);
    })(t0);
  }
  function render() {
    var list = filter ? themes.filter(function (t) { return t.platform === filter; }) : themes.slice();
    if (sort === 'hot') list.sort(function (a, b) { return (b.downloads + b.comments * 2) - (a.downloads + a.comments * 2); });
    $('count').textContent = list.length + '개'; shown = list;
    var sum = function (k) { return themes.reduce(function (n, t) { return n + (t[k] || 0); }, 0); };
    countTo($('stThemes'), themes.length); countTo($('stDown'), sum('downloads')); countTo($('stCm'), sum('comments'));
    Array.prototype.forEach.call($('filter').children, function (b) {
      var p = b.getAttribute('data-p'), n = p ? themes.filter(function (t) { return t.platform === p; }).length : themes.length;
      var i = b.querySelector('i') || b.appendChild(document.createElement('i')); i.textContent = ' ' + n;
    });
    (pvData || Promise.resolve(null)).catch(function () { return null; }).then(function (pv) {
      grid.textContent = '';
      if (!list.length) { grid.appendChild(el('div', 'empty', filter ? LABEL[filter] + ' 테마가 아직 없습니다.' : '등록된 테마가 아직 없습니다. 첫 테마를 올려 보세요.')); return; }
      list.forEach(function (t) { grid.appendChild(card(t, pv)); });
    });
  }
  async function load() {
    try {
      themes = (await api('GET', '/hub/themes')).themes;
      if (viewing) viewing = themes.filter(function (t) { return t.id === viewing.id; })[0] || null;
      render();
    } catch (e) { grid.textContent = ''; grid.appendChild(el('div', 'empty', '목록을 불러오지 못했습니다: ' + e.message)); }
  }

  // ── 상세 ─────────────────────────────────────────────────
  function fillActions(t) {
    var a = $('dActions'); a.textContent = '';
    $('dName').textContent = t.name; badges($('dName'), t);
    function b(text, cls, fn) { var x = el('button', cls || 'quiet', text); x.type = 'button'; x.addEventListener('click', fn); a.appendChild(x); return x; }
    if (embedded) {
      var s = stateOf(t);
      if (s === 'applied') b('적용 중', 'primary', function () {}).disabled = true;
      else if (s === 'update') b('업데이트 (' + t.rev + '번째 판 받기)', 'primary', function () { send('install', { id: t.id }); });
      else if (s === 'installed') b('메신저에 적용', 'primary', function () { send('apply', { id: t.id, pack: t.pack }); });
      else b('받아서 메신저에 적용', 'primary', function () { send('install', { id: t.id }); });
      if (s && !t.official) b('내 메신저에서 지우기', null, function () { send('remove', { id: t.id }); });
      if (t.platform !== myPlatform && myPlatform) a.appendChild(el('span', 'note', LABEL[t.platform] + ' 테마라 이 PC에서는 다르게 보일 수 있습니다.'));
    }
    var dl = el('a', 'btn dl' + (embedded ? '' : ' primary'));   // 브라우저에서는 내려받기가 주 동작이다
    dl.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>';
    // Mac 에서는 실행하면 바로 적용되는 설치 파일(dmg)을, 그 밖에는 테마 파일(json)을 준다. 메신저 안에서는 바로 적용 버튼이 따로 있다.
    var mac = (myPlatform === 'mac' && !embedded) || STATIC;
    dl.appendChild(document.createTextNode(mac ? 'Mac용 설치 파일 받기' : '파일 내려받기')); dl.setAttribute('download', '');
    dl.href = STATIC ? DMG.replace('{pack}', t.pack || t.id) : '/hub/themes/' + t.id + (mac ? '/dmg' : '/file');
    if (mac) {
      var note = el('span', 'note dl-note', STATIC ? '사내망에서 받을 수 있습니다. 처음 열 때 macOS 경고가 뜹니다.' : '처음 열 때 macOS 경고가 뜹니다.');
      var how = el('button', 'link', '설치 방법 보기'); how.type = 'button'; how.addEventListener('click', openGuide);
      note.appendChild(how); a.appendChild(note);
    }
    if (!STATIC) dl.addEventListener('click', function () { setTimeout(load, 800); });
    a.appendChild(dl);
    if (!t.official) b('수정 · 다시 올리기', null, function () { detail.close(); openEdit(t); });
  }
  function showComments(list) {
    var box = $('dComments'); box.textContent = '';
    $('dCmTitle').textContent = '댓글 ' + list.length;
    if (!list.length) { box.appendChild(el('div', 'note', '아직 댓글이 없습니다. 첫 댓글을 남겨 보세요.')); return; }
    list.forEach(function (c) {
      var row = el('div', 'cm'), head = el('div', 'cm-head');
      head.appendChild(el('b', null, c.author)); head.appendChild(el('span', null, day(c.at)));
      var rm = el('button', 'link', '지우기'); rm.type = 'button';
      rm.addEventListener('click', function () { removeComment(c); });
      head.appendChild(rm);
      row.appendChild(head); row.appendChild(el('div', 'cm-text', c.text));
      box.appendChild(row);
    });
  }
  function showTab(cm) {
    $('panePv').hidden = cm; $('paneCm').hidden = !cm;
    $('tabPv').setAttribute('aria-selected', String(!cm)); $('dCmTitle').setAttribute('aria-selected', String(cm));
  }
  $('tabPv').addEventListener('click', function () { showTab(false); });
  $('dCmTitle').addEventListener('click', function () { showTab(true); });
  function openDetail(t) {
    viewing = t; showTab(false);
    $('dPrev').hidden = $('dNext').hidden = shown.length < 2;
    fillActions(t);
    $('dMeta').textContent = metaText(t);
    $('dDesc').textContent = t.desc || '';
    $('cmMsg').textContent = ''; $('cmForm').reset(); $('cmForm').author.value = myName();
    gallery($('dPreview'), function () { return themeCss(t); });
    showComments([]);
    api('GET', '/hub/themes/' + t.id + '/comments').then(function (r) { if (viewing === t) showComments(r.comments); }).catch(function () {});
    if (!detail.open) detail.showModal();
    detail.querySelector('.dlg-in').scrollTop = 0;
  }
  function who(f, out) {
    if (!f.author.value.trim()) { out.textContent = '이름을 실명으로 적어 주세요.'; return null; }
    if (!f.empNo.value.trim()) { out.textContent = '사번을 적어 주세요.'; return null; }
    return { author: f.author.value.trim(), empNo: f.empNo.value.trim() };
  }
  $('cmForm').addEventListener('submit', async function (e) {
    e.preventDefault(); if (!viewing) return;
    var f = $('cmForm'), out = $('cmMsg'); out.textContent = '';
    if (!f.text.value.trim()) return void (out.textContent = '댓글 내용을 적어 주세요.');
    var p = who(f, out); if (!p) return;
    $('cmSubmit').disabled = true;
    try {
      var r = await api('POST', '/hub/themes/' + viewing.id + '/comments', { author: p.author, empNo: p.empNo, text: f.text.value });
      rememberName(p.author); f.text.value = ''; f.empNo.value = '';
      showComments(r.comments); viewing.comments = r.comments.length; $('dMeta').textContent = metaText(viewing); render();
    } catch (err) { out.textContent = err.message; }
    finally { $('cmSubmit').disabled = false; }
  });
  async function removeComment(c) {
    var f = $('cmForm'), out = $('cmMsg'); out.textContent = '';
    var p = who(f, out); if (!p) { out.textContent = '내 댓글을 지우려면 위 칸에 이름과 사번을 적고 다시 눌러 주세요.'; return; }
    if (!confirm('이 댓글을 지울까요?')) return;
    try {
      var r = await api('DELETE', '/hub/themes/' + viewing.id + '/comments/' + c.id, p);
      showComments(r.comments); viewing.comments = r.comments.length; $('dMeta').textContent = metaText(viewing); render();
    } catch (err) { out.textContent = err.message; }
  }
  $('dClose').addEventListener('click', function () { detail.close(); });
  // 상세를 닫지 않고 이전 · 다음 테마로 넘어간다 (지금 목록에 보이는 순서대로)
  function stepTheme(d) {
    if (!viewing || shown.length < 2) return;
    var k = shown.map(function (t) { return t.id; }).indexOf(viewing.id);
    openDetail(shown[(k + d + shown.length) % shown.length]);
  }
  $('dPrev').addEventListener('click', function () { stepTheme(-1); });
  $('dNext').addEventListener('click', function () { stepTheme(1); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    var d = e.key === 'ArrowLeft' ? -1 : 1;
    if ($('zoom').open) { e.preventDefault(); zoomStep(d); }
    else if (detail.open && !dlg.open) { e.preventDefault(); stepTheme(d); }
  });
  detail.addEventListener('close', function () { viewing = null; $('dPreview').textContent = ''; });

  // ── 등록 · 수정 창 ───────────────────────────────────────
  function showPlatform(text, warn) { $('platformBox').textContent = text; $('platformBox').className = 'platform' + (warn ? ' warn' : ''); }
  function setDrop(title, name, has) { $('dropTitle').textContent = title; $('dropName').textContent = name; $('drop').classList.toggle('has', !!has); }
  var dropIdle = ['파일을 끌어다 놓거나 눌러서 고르세요', '.dmtheme.json'];
  function resetForm() { form.reset(); msg.textContent = ''; picked = null; $('fPreviewWrap').hidden = true; $('fPreview').textContent = ''; $('trial').hidden = true; setDrop(dropIdle[0], dropIdle[1]); }
  ['dragenter', 'dragover'].forEach(function (n) { $('drop').addEventListener(n, function () { $('drop').classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (n) { $('drop').addEventListener(n, function () { $('drop').classList.remove('over'); }); });
  function openNew() {
    editing = null; dropIdle = ['파일을 끌어다 놓거나 눌러서 고르세요', '.dmtheme.json']; resetForm();
    $('dlgTitle').textContent = '테마 등록'; $('submit').textContent = '등록';
    $('del').hidden = true; form.author.readOnly = false; form.author.value = myName();
    form.file.disabled = false;
    $('personHint').textContent = '실명과 사번으로 등록합니다. 나중에 고칠 때 같은 이름과 사번을 적어야 합니다.';
    $('fileHint').textContent = '모양(CSS)만 담긴 파일이어야 합니다.';
    if (myPlatform) showPlatform('이 PC는 ' + PC[myPlatform] + '입니다. ' + LABEL[myPlatform] + ' 테마로 등록됩니다.');
    else showPlatform('Windows 또는 Mac PC에서만 등록할 수 있습니다.', true);
    $('submit').disabled = !myPlatform;
    if (STATIC) {   // 보기 전용 페이지: 파일 검사와 미리보기까지만 여기서 하고, 등록은 사내 저장소에 요청 글로 남긴다
      $('submit').textContent = '등록 요청하기'; $('submit').disabled = false;
      form.author.required = false; form.empNo.required = false;
      $('fileHint').textContent = '모양(CSS)만 담긴 파일이어야 합니다. 파일은 이 화면에서 검사와 미리보기만 하고 어디로도 보내지 않습니다.';
    }
    dlg.showModal();
  }
  function openEdit(t) {
    editing = t; dropIdle = ['고친 파일이 있으면 여기에 올리세요', '비워 두면 지금 파일(' + t.rev + '번째 판)을 그대로 둡니다']; resetForm();
    $('dlgTitle').textContent = '테마 수정'; $('submit').textContent = '저장';
    form.name.value = t.name; form.desc.value = t.desc || '';
    form.author.value = t.author; form.author.readOnly = true;
    $('personHint').textContent = '등록한 본인만 고칠 수 있습니다. 등록할 때 적은 사번을 적어 주세요.';
    $('del').hidden = false; $('submit').disabled = false;
    var same = myPlatform === t.platform;
    showPlatform(LABEL[t.platform] + '으로 등록된 테마입니다.' + (same ? '' : ' 파일은 ' + PC[t.platform] + ' PC에서만 다시 올릴 수 있습니다. 이름과 설명은 여기서 고칠 수 있습니다.'), !same);
    form.file.disabled = !same;
    $('fileHint').textContent = same ? '모양(CSS)만 담긴 파일이어야 합니다.' : '';
    dlg.showModal();
  }
  // 파일을 읽어 형식과 내용을 미리 살핀다 (서버도 같은 검사를 다시 한다)
  function checkFile(raw) {
    if (!raw || raw.format !== 'daou-messenger-theme') return '다우메신저 테마 파일(.dmtheme.json)이 아닙니다.';
    if (typeof raw.css !== 'string' || !raw.css.trim()) return '테마 파일에 모양(CSS)이 들어 있지 않습니다.';
    var plain = raw.css.replace(/\/\*[\s\S]*?\*\//g, '');
    if (/@import/i.test(plain)) return '바깥 파일을 불러오는 구문(@import)이 있어 등록할 수 없습니다.';
    var re = /url\(\s*(['"]?)\s*([^)]*)\)/gi, m;
    while ((m = re.exec(plain))) if (!/^data:/i.test(m[2].trim())) return '바깥 주소를 부르는 구문(url)이 있어 등록할 수 없습니다.';
    return null;
  }
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (file.size > 2.5 * 1024 * 1024) return reject(new Error('파일이 너무 큽니다.'));
      var fr = new FileReader();
      fr.onload = function () { try { resolve(JSON.parse(String(fr.result))); } catch (e) { reject(new Error('테마 파일을 읽을 수 없습니다 (JSON 형식이 아님).')); } };
      fr.onerror = function () { reject(new Error('테마 파일을 읽을 수 없습니다.')); };
      fr.readAsText(file);
    });
  }
  form.file.addEventListener('change', async function () {
    msg.textContent = ''; picked = null; $('fPreviewWrap').hidden = true; $('fPreview').textContent = ''; $('trial').hidden = true; setDrop(dropIdle[0], dropIdle[1]);
    var file = form.file.files[0]; if (!file) return;
    try {
      var raw = await readFile(file), err = checkFile(raw);
      if (err) throw new Error(err);
      picked = raw;
      if (!form.name.value.trim() && raw.name) form.name.value = String(raw.name).slice(0, 30);
      setDrop(file.name, '다른 파일로 바꾸려면 다시 누르세요', true);
      $('fPreviewWrap').hidden = false; $('trial').hidden = !embedded;
      gallery($('fPreview'), function () { return Promise.resolve({ css: raw.css, features: raw.features === true }); });
    } catch (e) { msg.textContent = e.message; form.file.value = ''; }
  });
  $('trial').addEventListener('click', function () {
    if (!picked) return;
    send('trial', { file: { format: picked.format, name: form.name.value || picked.name || '시험', css: picked.css, colors: picked.colors, features: picked.features === true } });
  });
  form.addEventListener('submit', async function (e) {
    e.preventDefault(); msg.textContent = '';
    var hasFile = !form.file.disabled && !!form.file.files[0];
    if (!form.name.value.trim()) return void (msg.textContent = '테마 이름을 적어 주세요.');
    if (STATIC) {
      if (!hasFile || !picked) return void (msg.textContent = '테마 파일을 골라 주세요.');
      var text = '테마 이름: ' + form.name.value.trim() + '\n소개: ' + form.desc.value.trim() + '\n\n(여기에 .dmtheme.json 파일을 끌어다 첨부해 주세요)';
      window.open(REQUEST + '?title=' + encodeURIComponent('[테마 등록] ' + form.name.value.trim()) + '&body=' + encodeURIComponent(text), '_blank', 'noopener');
      return void (msg.textContent = '사내 저장소의 등록 요청 화면을 열었습니다. 그 화면에 테마 파일을 첨부해 올려 주세요. (사내망 · gitea 로그인 필요)');
    }
    var p = who(form, msg); if (!p) return;
    if (!editing && !hasFile) return void (msg.textContent = '테마 파일을 골라 주세요.');
    if (hasFile && !picked) return void (msg.textContent = '테마 파일을 다시 골라 주세요.');
    if (hasFile && !form.tested.checked) return void (msg.textContent = '올리는 파일을 내 PC에서 확인했는지 표시해 주세요.');
    var body = { name: form.name.value, desc: form.desc.value, author: p.author, empNo: p.empNo, tested: form.tested.checked };
    if (hasFile) body.file = picked;
    $('submit').disabled = true;
    try {
      if (editing) await api('PUT', '/hub/themes/' + editing.id, body);
      else { await api('POST', '/hub/themes', body); rememberName(p.author); }
      dlg.close(); toast(editing ? '고친 내용을 저장했습니다.' : '테마를 등록했습니다.');
      await load();
    } catch (err) { msg.textContent = err.message; }
    finally { $('submit').disabled = false; }
  });
  $('del').addEventListener('click', async function () {
    if (!editing) return;
    msg.textContent = '';
    var p = who(form, msg); if (!p) return;
    if (!confirm('"' + editing.name + '" 테마를 라이브러리에서 삭제할까요? 되돌릴 수 없습니다.')) return;
    try { await api('DELETE', '/hub/themes/' + editing.id, p); dlg.close(); toast('테마를 삭제했습니다.'); await load(); }
    catch (err) { msg.textContent = err.message; }
  });
  $('cancel').addEventListener('click', function () { dlg.close(); });
  $('cancelX').addEventListener('click', function () { dlg.close(); });
  $('openNew').addEventListener('click', openNew);
  Array.prototype.forEach.call(document.querySelectorAll('[data-new]'), function (b) { b.addEventListener('click', openNew); });
  window.addEventListener('scroll', function () { $('nav').classList.toggle('scrolled', window.scrollY > 8); }, { passive: true });
  function seg(id, key, set) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      set(b.getAttribute(key));
      Array.prototype.forEach.call($(id).children, function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      render();
    });
  }
  seg('filter', 'data-p', function (v) { filter = v; });
  seg('sort', 'data-s', function (v) { sort = v; });

  if (embedded) document.body.classList.add('embedded');
  (async function () {
    try { myPlatform = (await api('GET', '/hub/me')).platform; } catch (e) { myPlatform = null; }
    loadPv().catch(function () {});
    await load();
    send('hello');
  })();
})();
