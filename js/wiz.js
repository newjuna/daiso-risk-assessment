/* 매장 위험성평가 · R2.0 단계별 진행 화면 틀
 * - 화면 한 장씩 오른쪽으로 넘어가는 진행 (다음 › / 이전)
 * - 위쪽 순서 막대 (준비 → 계획 → … → 고친 뒤)
 * - 따라 해 보기 (칸에 불 비추기 · 손가락 움직임 · 설명 상자)
 * - 단계 끝 축하 카드
 * - 휴대폰 뒤로 가기 버튼 = 이전 화면
 */
window.Wiz = (function () {
  'use strict';
  var LABEL = ['준비', '계획', '둘러보기', '의견', '위험', '고칠것', '알리기', '제출', '고친뒤'];
  var st = null, cur = null, backFn = null, keyFn = null, leave = [];

  function byId(id) { return st ? st.querySelector('#' + id) : null; }
  function q(s) { return cur ? cur.querySelector(s) : null; }
  function qa(s) { return cur ? Array.prototype.slice.call(cur.querySelectorAll(s)) : []; }
  function view() { return byId('wView'); }

  /* ---------- 열기 · 닫기 ---------- */
  function open() {
    if (st) return;
    var logo = (document.querySelector('.hd img') || {}).src || '';
    st = document.createElement('div');
    st.className = 'stage';
    st.innerHTML =
      '<div class="lhead" id="wHead"><img src="' + logo + '" alt="다이소"><span class="bar"></span><span>매장 위험성평가</span></div>' +
      '<div class="wbar" id="wBar" hidden><div class="s"><span id="wTitle"></span><button type="button" class="wx" id="wX" aria-label="매장 홈으로">✕</button></div><div class="dots" id="wDots"></div></div>' +
      '<div class="wview" id="wView"></div>';
    document.body.appendChild(st);
    document.body.classList.add('staged');
    try { history.pushState({ ra: 1 }, ''); } catch (e) { }
    window.addEventListener('popstate', onPop);
  }
  // 화면을 떠날 때 할 일 (실시간 듣기 끄기 등) · 다음 화면으로 넘어가면 한 번 실행되고 지워짐
  function onLeave(fn) { leave.push(fn); }
  function runLeave() { var l = leave; leave = []; l.forEach(function (f) { try { f(); } catch (e) { } }); }
  function close() {
    if (!st) return;
    runLeave();
    window.removeEventListener('popstate', onPop);
    st.parentNode.removeChild(st);
    st = null; cur = null; backFn = null; keyFn = null;
    document.body.classList.remove('staged');
  }
  // 휴대폰 뒤로 가기: 앱을 닫지 않고 이전 화면으로
  function onPop() {
    if (!st) return;
    try { history.pushState({ ra: 1 }, ''); } catch (e) { }
    if (byId('wCoach')) { closeCoach(); return; }
    if (backFn) backFn();
  }
  document.addEventListener('keydown', function (e) { if (st && keyFn && !byId('wCoach')) keyFn(e); });

  /* ---------- 화면 넘기기 ---------- */
  // o: step(-1 = 순서 막대 없음), done(단계별 완료 배열), bar(막대 위 글자), back, dir('back'), cele, after, key, x(✕ 눌렀을 때)
  function show(html, o) {
    o = o || {};
    if (!st) open();
    closeCoach();
    runLeave();
    var v = view(), p = document.createElement('div');
    p.className = 'wpage in' + (o.dir === 'back' ? ' back' : '') + (o.cele ? ' cele' : '');
    p.innerHTML = html;
    v.appendChild(p);
    if (cur) {
      var old = cur;
      old.className = 'wpage out' + (o.dir === 'back' ? ' back' : '') + (old.classList.contains('cele') ? ' cele' : '');
      setTimeout(function () { if (old.parentNode) old.parentNode.removeChild(old); }, 470);
    }
    requestAnimationFrame(function () { requestAnimationFrame(function () { p.classList.remove('in'); p.classList.remove('back'); }); });
    cur = p; backFn = o.back || null; keyFn = o.key || null;
    bar(o);
    var prev = p.querySelector('#wPrev');
    if (prev) prev.onclick = function () { if (backFn) backFn(); };
    if (o.after) setTimeout(function () { if (cur === p) o.after(); }, 600);
    return p;
  }
  function bar(o) {
    var head = byId('wHead'), b = byId('wBar');
    if (o.step == null || o.step < 0) { b.hidden = true; head.hidden = false; return; }
    head.hidden = true; b.hidden = false;
    byId('wTitle').textContent = o.bar || '';
    var done = o.done || [];
    byId('wDots').innerHTML = LABEL.map(function (s, i) {
      var c = i === o.step ? 'n' : done[i] ? 'd' : '';
      return '<i class="' + c + '">' + (c === 'd' ? '✓' : s) + '</i>';
    }).join('');
    byId('wX').onclick = o.x || backFn || function () { };
  }
  // 아래 버튼 줄: prev = 이전 버튼 글자, next = 다음 버튼 글자, dis = 다음 버튼 잠금
  function foot(o) {
    o = o || {};
    return '<div class="foot">' +
      (o.prev ? '<button class="btn ghost" type="button" id="wPrev">' + o.prev + '</button>' : '') +
      (o.next ? '<button class="btn" type="button" id="wNext"' + (o.dis ? ' disabled' : '') + '>' + o.next + '</button>' : '') +
      '</div>';
  }
  // 단계 끝 축하 카드
  function cele(o) {
    var p = show(
      '<div class="ring">' + (o.icon || '✓') + '</div><h2>' + o.title + '</h2><p class="d">' + o.msg + '</p>' +
      (o.next ? '<div class="next"><small>' + (o.kick || '') + '</small><b>' + o.next + '</b>' +
        (o.list && o.list.length ? '<ul>' + o.list.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' : '') + '</div>' : '') +
      '<div class="foot col"><button class="btn" type="button" id="wGo">' + o.btn + '</button>' +
      (o.btn2 ? '<button class="btn line" type="button" id="wGo2">' + o.btn2 + '</button>' : '') + '</div>',
      { step: o.step, done: o.done, bar: o.bar, cele: true, back: o.back || o.go, x: o.x });
    p.querySelector('#wGo').onclick = o.go;
    if (o.btn2) p.querySelector('#wGo2').onclick = o.go2;
    return p;
  }

  /* ---------- 따라 해 보기 ---------- */
  function rect(el) {
    var a = el.getBoundingClientRect(), b = view().getBoundingClientRect();
    return { l: a.left - b.left, t: a.top - b.top, w: a.width, h: a.height };
  }
  function coach() { return byId('wCoach'); }
  function closeCoach() { var c = coach(); if (c) c.parentNode.removeChild(c); }
  // 칸 하나에 불 비추고 설명 상자 띄우기 · btns: [['글자', 함수, 'g'(회색)], …]
  function spot(el, html, btns) {
    closeCoach();
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    var c = document.createElement('div');
    c.className = 'coach'; c.id = 'wCoach';
    c.innerHTML = '<div class="spot"></div><div class="tip"></div>';
    view().appendChild(c);
    spotRect(rect(el), true);
    tip(html, btns);
    // 화면이 넘어오는 중이거나 글자가 올라오는 중이면 위치가 조금 어긋나므로 잠시 뒤 다시 맞춤
    [120, 450, 900].forEach(function (ms) {
      setTimeout(function () { if (coach() === c && !c._manual && el.isConnected !== false) { spotRect(rect(el), true); placeTip(); } }, ms);
    });
    return c;
  }
  function spotRect(r, auto) {
    var c = coach(); if (!c) return;
    if (!auto) c._manual = true;
    var s = c.querySelector('.spot');
    s.style.left = (r.l - 6) + 'px'; s.style.top = (r.t - 6) + 'px';
    s.style.width = (r.w + 12) + 'px'; s.style.height = (r.h + 12) + 'px';
    s.setAttribute('data-r', JSON.stringify(r));
  }
  // 설명 상자: 불 비춘 칸 아래가 모자라면 위에 띄움
  function tip(html, btns, top) {
    var c = coach(); if (!c) return;
    var t = c.querySelector('.tip'), r = JSON.parse(c.querySelector('.spot').getAttribute('data-r') || '{"l":0,"t":0,"w":0,"h":0}');
    t.style.display = 'block';
    t.innerHTML = html + (btns && btns.length ? '<div class="tb">' + btns.map(function (b, i) { return '<button type="button" data-b="' + i + '"' + (b[2] ? ' class="g"' : '') + '>' + b[0] + '</button>'; }).join('') + '</div>' : '');
    (btns || []).forEach(function (b, i) { t.querySelector('[data-b="' + i + '"]').onclick = b[1]; });
    c._top = top;
    placeTip();
  }
  function placeTip() {
    var c = coach(); if (!c) return;
    var t = c.querySelector('.tip'), r = JSON.parse(c.querySelector('.spot').getAttribute('data-r') || '{"l":0,"t":0,"w":0,"h":0}');
    if (t.style.display === 'none') return;
    var vh = view().clientHeight, th = t.offsetHeight, y = c._top;
    if (y == null) { y = r.t + r.h + 22; if (y + th > vh - 10) y = r.t - th - 22; }
    t.style.top = Math.max(10, Math.min(y, vh - th - 10)) + 'px';
  }
  function hideTip() { var c = coach(); if (c) c.querySelector('.tip').style.display = 'none'; }
  function finger(x, y) {
    var c = coach(); if (!c) return;
    var f = c.querySelector('.finger');
    if (!f) { f = document.createElement('div'); f.className = 'finger'; f.textContent = '👆'; f.style.left = (x + 40) + 'px'; f.style.top = (y + 120) + 'px'; c.appendChild(f); void f.offsetWidth; }
    f.style.opacity = 1; f.style.left = x + 'px'; f.style.top = y + 'px';
  }
  function tap() { var f = coach() && coach().querySelector('.finger'); if (!f) return; f.classList.add('tap'); setTimeout(function () { f.classList.remove('tap'); }, 260); }
  function fingerHide() { var f = coach() && coach().querySelector('.finger'); if (f) f.style.opacity = 0; }
  // 처음 한 번만 보여 줄 때
  function once(key) {
    try { if (localStorage.getItem('ra_c_' + key)) return false; localStorage.setItem('ra_c_' + key, '1'); } catch (e) { }
    return true;
  }

  return {
    LABEL: LABEL, open: open, close: close, isOpen: function () { return !!st; }, onLeave: onLeave,
    show: show, foot: foot, cele: cele, $: q, $$: qa,
    rect: rect, spot: spot, spotRect: spotRect, tip: tip, hideTip: hideTip, closeCoach: closeCoach,
    finger: finger, tap: tap, fingerHide: fingerHide, once: once
  };
})();
