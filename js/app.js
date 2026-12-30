/* 매장 위험성평가 · R1.4
 * - 첫 화면: 접속 구분 (점장은 다음 버전)
 * - 안전보건팀·파트장: 구글 로그인 (마스터 또는 관리자 명단에 있는 계정만)
 * - 안전보건팀: 매장정보 갱신 (매장담당현황 붙여넣기 → 비교 → 저장)
 * - 마스터: 관리자 명단 (안전보건팀·파트장 계정 등록)
 */
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var MASTERS = (CFG.MASTER_EMAILS || []).map(function (e) { return String(e).toLowerCase(); });
  var $ = function (s) { return document.querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n(v) { return Number(v || 0).toLocaleString('ko-KR'); }
  function fmtTime(ts) {
    if (!ts || !ts.toDate) return '';
    var d = ts.toDate(), p = function (x) { return ('0' + x).slice(-2); };
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '. ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  var toastT = null;
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2600); }
  function busy(on, msg) { $('#cover').hidden = !on; if (msg) $('#coverMsg').textContent = msg; }

  $('#ver').textContent = CFG.VERSION || '';
  var view = $('#view');

  if (!window.firebase || !window.FIREBASE_CONFIG) { view.innerHTML = '<p class="help show">프로그램을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로 고침해 주세요.</p>'; return; }
  firebase.initializeApp(window.FIREBASE_CONFIG);
  var auth = firebase.auth(), db = firebase.firestore();
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };
  var me = null, homeMsg = '';
  function rid() { var a = new Uint8Array(9); (window.crypto || window.msCrypto).getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  var RA = {
    db: db, auth: auth, esc: esc, toast: toast, busy: busy, view: view,
    home: function () { renderHome(); },
    setHomeMsg: function (m) { homeMsg = m; },
    homeMsg: function (m) { homeMsg = m; renderHome(); }
  };
  var Mgr = window.MgrApp ? window.MgrApp(RA) : null;
  // QR로 들어온 근로자 (주소 ?j=회의번호)
  var joinId = (location.search.match(/[?&]j=([a-z0-9]{10,40})/i) || [])[1] || '';
  var Worker = joinId && window.WorkerApp ? window.WorkerApp(RA) : null;

  /* ---------------- 첫 화면 ---------------- */
  function renderHome() {
    var msg = homeMsg; homeMsg = '';
    view.innerHTML =
      '<h1>우리 매장<br><em>위험성평가</em></h1>' +
      '<p class="desc">접속 구분을 고르세요.</p>' +
      '<div class="cards">' +
      '<button class="card main" type="button" id="btnMgr"><b>점장</b><small>매장명과 매장코드로 접속</small></button>' +
      '<button class="card" type="button" id="btnAdmin"><b>안전보건팀 · 파트장</b><small>등록된 구글 계정으로 로그인</small></button>' +
      '</div>' + (msg ? '<p class="help show">' + msg + '</p>' : '');
    $('#btnAdmin').onclick = loginGoogle;
    $('#btnMgr').onclick = function () { if (Mgr) Mgr.start(); };
  }
  function loginGoogle() {
    var p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    busy(true, '구글 로그인 중');
    auth.signInWithPopup(p).catch(function (e) {
      busy(false);
      var c = (e && e.code) || '';
      if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return;
      if (c === 'auth/unauthorized-domain') homeMsg = 'Firebase 콘솔 → Authentication → 설정 → <b>승인된 도메인</b>에 <b>newjuna.github.io</b>를 추가해 주세요.';
      else if (c === 'auth/popup-blocked') homeMsg = '팝업이 막혔습니다. 브라우저 주소창 오른쪽의 팝업 차단 표시를 눌러 허용해 주세요.';
      else if (c === 'auth/operation-not-allowed') homeMsg = 'Firebase 콘솔 → Authentication → 로그인 방법에서 <b>Google</b>을 사용 설정해 주세요.';
      else homeMsg = '로그인 오류: ' + esc(c || e);
      renderHome();
    });
  }

  if (Worker) Worker.boot(joinId); else renderHome(); // 로그인 확인을 기다리지 않고 첫 화면을 먼저 보여줌
  auth.onAuthStateChanged(function (u) {
    busy(false);
    if (Worker) { Worker.onAuth(u); return; }
    if (!u) { me = null; renderHome(); return; }
    if (u.isAnonymous) { me = null; if (Mgr) Mgr.resume(); else renderHome(); return; }
    var email = String(u.email || '').toLowerCase();
    if (MASTERS.indexOf(email) >= 0) { me = { email: email, role: 'safety', name: '마스터', master: true }; renderAdmin('stores'); return; }
    db.collection('admins').doc(email).get().then(function (d) {
      if (!d.exists) throw new Error('not-registered');
      var a = d.data();
      me = { email: email, role: a.role, name: a.name || '', master: false };
      if (a.role === 'safety') renderAdmin('stores'); else renderPart();
    }).catch(function () {
      homeMsg = '등록되지 않은 계정입니다 (' + esc(email) + '). 안전보건팀에 등록을 요청해 주세요.';
      auth.signOut();
    });
  });

  /* ---------------- 공통 틀 ---------------- */
  function whoBar() {
    return '<div class="who"><span>' + esc(me.name ? me.name + ' · ' : '') + esc(me.email) + '<br><small>' + (me.role === 'safety' ? '안전보건팀' : '파트장') + (me.master ? ' (마스터)' : '') + '</small></span>' +
      '<button class="link" type="button" id="btnOut">로그아웃</button></div>';
  }
  function bindOut() { $('#btnOut').onclick = function () { auth.signOut(); }; }
  function renderAdmin(tab) {
    var tabs = [['stores', '매장정보 갱신']];
    if (me.master) tabs.push(['admins', '관리자 명단']);
    view.innerHTML = whoBar() +
      '<nav class="tabs">' + tabs.map(function (t) { return '<button type="button" data-t="' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</nav>' +
      '<div id="pane"></div>';
    bindOut();
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.onclick = function () { renderAdmin(b.getAttribute('data-t')); }; });
    if (tab === 'admins' && me.master) paneAdmins($('#pane')); else paneStores($('#pane'));
  }
  function renderPart() {
    view.innerHTML = whoBar() + '<section class="box"><h2>파트장 화면</h2><p class="desc">담당 매장의 위험성평가 실시 현황은 다음 버전에서 열립니다.</p></section>';
    bindOut();
  }

  /* ---------------- 매장정보 갱신 ---------------- */
  var pending = null;
  function paneStores(pane) {
    pending = null;
    pane.innerHTML =
      '<section class="box"><h2>매장정보 갱신</h2>' +
      '<ol class="steps"><li>매장담당현황 엑셀을 엽니다.</li><li>표 안을 한 번 누르고 <b>Ctrl+A</b> (전체 선택) → <b>Ctrl+C</b> (복사)</li><li>아래 칸을 누르고 <b>Ctrl+V</b> (붙여넣기) → <b>확인하기</b></li></ol>' +
      '<p class="note">연락처·가맹점주·주소 칸은 이 화면에서 바로 지워지고 서버로 보내지 않습니다.</p>' +
      '<div id="lastUp" class="muted">최근 갱신 기록을 불러오는 중…</div>' +
      '<textarea id="paste" placeholder="여기에 붙여넣기 (Ctrl+V)" spellcheck="false" autocomplete="off"></textarea>' +
      '<button class="btn" id="btnCheck" type="button">확인하기</button></section>' +
      '<div id="result"></div>';
    $('#btnCheck').onclick = doCheck;
    db.collection('uploads').orderBy('at', 'desc').limit(1).get().then(function (s) {
      var el = $('#lastUp'); if (!el) return;
      if (s.empty) { el.textContent = '아직 갱신 기록이 없습니다. 처음 한 번은 전체 매장이 "신규"로 나옵니다.'; return; }
      var u = s.docs[0].data();
      el.textContent = '최근 갱신: ' + fmtTime(u.at) + ' · ' + (u.by || '') + ' · 대상 ' + n(u.inScope) + '개 매장';
    }).catch(function (e) { var el = $('#lastUp'); if (el) el.textContent = '갱신 기록을 불러오지 못했습니다 (' + esc(e.code || e) + ')'; });
  }

  function doCheck() {
    var ta = $('#paste'), text = ta.value;
    ta.value = ''; // 연락처가 들어 있는 원문은 바로 지운다
    if (!text.trim()) { toast('붙여넣은 내용이 없습니다.'); return; }
    var r;
    try { r = StoreParse.parse(text); } catch (e) { text = null; $('#result').innerHTML = '<p class="help show">' + esc(e.message) + '</p>'; return; }
    text = null;
    busy(true, '저장된 매장정보와 비교하는 중');
    db.collection('stores').get().then(function (snap) {
      var old = {};
      snap.forEach(function (d) { old[d.id] = d.data(); });
      // 점장 로그인 목록에 쓰는 무작위 번호 (매장코드와 무관 · 한 번 정하면 유지)
      r.stores.forEach(function (s) { s.sid = (old[s.code] && old[s.code].sid) || rid(); });
      var d = StoreParse.diff(old, r.stores);
      pending = { r: r, d: d, oldCount: Object.keys(old).filter(function (k) { return old[k].active !== false; }).length };
      busy(false);
      renderResult();
    }).catch(function (e) { busy(false); $('#result').innerHTML = '<p class="help show">저장된 매장정보를 불러오지 못했습니다: ' + esc(e.code || e) + '</p>'; });
  }

  function list(title, rows, fn) {
    if (!rows.length) return '';
    var more = rows.length > 100 ? '<li class="muted">… 외 ' + n(rows.length - 100) + '개</li>' : '';
    return '<details class="chg"><summary>' + title + ' <b>' + n(rows.length) + '</b></summary><ul>' + rows.slice(0, 100).map(fn).join('') + more + '</ul></details>';
  }
  function renderResult() {
    var r = pending.r, d = pending.d, ex = r.excluded;
    var writes = d.added.length + d.changed.length + d.removed.length;
    var bigRemove = pending.oldCount > 0 && d.removed.length > pending.oldCount * 0.1;
    var html =
      '<section class="box"><h2>확인 결과</h2>' +
      '<div class="grid">' +
      '<div><small>붙여넣은 매장</small><b>' + n(r.total) + '</b></div>' +
      '<div class="hl"><small>대상 매장</small><b>' + n(r.stores.length) + '</b></div>' +
      '<div><small>점장</small><b>' + n(r.people) + '</b><em>겸직 ' + n(r.multi) + '</em></div>' +
      '<div><small>점장 공석</small><b>' + n(r.vacant) + '</b><em>파트장 평가</em></div>' +
      '<div><small>팀</small><b>' + n(r.teams) + '</b></div>' +
      '<div><small>파트장</small><b>' + n(r.parts) + '</b></div>' +
      '</div>' +
      '<p class="muted">제외: 가맹 ' + n(ex.franchise) + ' · 기타출고 ' + n(ex.etc) + ' · 제외 매장(폐점일) ' + n(ex.closed) + (ex.other ? ' · 형태 없음 ' + n(ex.other) : '') + (r.skipped ? ' · 매장코드 없는 줄 ' + n(r.skipped) : '') + '</p>' +
      '<p class="note">서버로 보내지 않는 칸: ' + esc(r.dropped.join(', ')) + '</p>' +
      '</section>' +
      '<section class="box"><h2>바뀌는 내용</h2>' +
      '<div class="grid">' +
      '<div><small>신규</small><b>' + n(d.added.length) + '</b></div>' +
      '<div' + (d.removed.length ? ' class="hl"' : '') + '><small>대상에서 빠짐</small><b>' + n(d.removed.length) + '</b></div>' +
      '<div' + (d.mgrChanged.length ? ' class="hl"' : '') + '><small>점장 변경</small><b>' + n(d.mgrChanged.length) + '</b></div>' +
      '<div><small>파트장 변경</small><b>' + n(d.partChanged.length) + '</b></div>' +
      '<div><small>정보 변경</small><b>' + n(d.changed.length) + '</b></div>' +
      '<div><small>변경 없음</small><b>' + n(d.same) + '</b></div>' +
      '</div>' +
      list('점장 변경', d.mgrChanged, function (x) { return '<li>' + esc(x.s.name) + ' · ' + esc(x.from) + ' → <b>' + esc(x.s.mgr || '(공석)') + '</b></li>'; }) +
      list('파트장 변경', d.partChanged, function (x) { return '<li>' + esc(x.s.name) + ' · ' + esc(x.from) + ' → <b>' + esc(x.s.part) + '</b></li>'; }) +
      list('대상에서 빠지는 매장', d.removed, function (o) { return '<li>' + esc(o.name) + ' (' + esc(o.team) + ')</li>'; }) +
      list('신규 매장', d.added, function (s) { return '<li>' + esc(s.name) + ' · ' + esc(s.type) + ' · 오픈 ' + esc(s.open) + '</li>'; }) +
      (bigRemove ? '<label class="warn"><input type="checkbox" id="okRemove"> 대상에서 빠지는 매장이 ' + n(d.removed.length) + '개로 많습니다. 엑셀 전체를 복사한 것이 맞습니다.</label>' : '') +
      (writes ? '<button class="btn" id="btnSave" type="button">저장하기 (' + n(writes) + '건)</button>' : '<p class="note">바뀐 내용이 없어 저장할 것이 없습니다.</p>') +
      '<button class="btn ghost" id="btnCancel" type="button">취소</button>' +
      '</section>';
    $('#result').innerHTML = html;
    if ($('#btnSave')) $('#btnSave').onclick = function () {
      if (bigRemove && !$('#okRemove').checked) { toast('빠지는 매장 확인란에 체크해 주세요.'); return; }
      doSave();
    };
    $('#btnCancel').onclick = function () { pending = null; $('#result').innerHTML = ''; };
    $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function doSave() {
    var p = pending; if (!p) return;
    var d = p.d, up = db.collection('uploads').doc(), uid = up.id, ops = [];
    d.added.concat(d.changed).forEach(function (s) {
      var o = {}; StoreParse.STORE_FIELDS.forEach(function (f) { o[f] = s[f] === undefined ? null : s[f]; });
      o.active = true; o.updatedAt = TS(); o.uploadId = uid;
      ops.push({ t: 'set', ref: db.collection('stores').doc(s.code), data: o });
    });
    d.removed.forEach(function (o) { ops.push({ t: 'update', ref: db.collection('stores').doc(o.code), data: { active: false, updatedAt: TS(), uploadId: uid } }); });
    var size = 400, chunks = [];
    for (var i = 0; i < ops.length; i += size) chunks.push(ops.slice(i, i + size));
    var done = 0;
    busy(true, '저장하는 중 (0 / ' + n(ops.length) + ')');
    chunks.reduce(function (prev, ch) {
      return prev.then(function () {
        var b = db.batch();
        ch.forEach(function (op) { if (op.t === 'set') b.set(op.ref, op.data); else b.update(op.ref, op.data); });
        return b.commit().then(function () { done += ch.length; busy(true, '저장하는 중 (' + n(done) + ' / ' + n(ops.length) + ')'); });
      });
    }, Promise.resolve()).then(function () {
      // 점장 로그인 화면의 매장 검색 목록 (매장명·팀·무작위 번호만 · 매장코드 없음 · 점장 공석 매장 제외)
      var listPub = p.r.stores.filter(function (s) { return !s.mgrVacant; }).map(function (s) { return { s: s.sid, n: s.name, t: s.team }; })
        .sort(function (a, b) { return a.n.localeCompare(b.n, 'ko'); });
      return db.collection('pub').doc('stores').set({ list: listPub, at: TS() });
    }).then(function () {
      return up.set({
        at: TS(), by: me.email, total: p.r.total, inScope: p.r.stores.length,
        added: d.added.length, removed: d.removed.length, changed: d.changed.length,
        mgrChanged: d.mgrChanged.length, partChanged: d.partChanged.length, vacant: p.r.vacant
      });
    }).then(function () {
      busy(false);
      paneStores($('#pane'));
      $('#result').innerHTML = '<section class="box done"><h2>저장했습니다</h2><p class="desc">대상 ' + n(p.r.stores.length) + '개 매장 · 반영 ' + n(ops.length) + '건</p></section>';
    }).catch(function (e) {
      busy(false);
      $('#result').insertAdjacentHTML('afterbegin', '<p class="help show">저장 중 오류가 났습니다 (' + n(done) + '건까지 저장됨): ' + esc(e.code || e) + '<br>같은 내용을 다시 붙여넣고 저장하면 나머지가 이어서 저장됩니다.</p>');
    });
  }

  /* ---------------- 관리자 명단 (마스터) ---------------- */
  function paneAdmins(pane) {
    pane.innerHTML =
      '<section class="box"><h2>관리자 명단</h2>' +
      '<p class="desc">여기에 등록한 구글 계정만 로그인할 수 있습니다. 마스터 계정은 등록하지 않아도 됩니다.</p>' +
      '<div class="form">' +
      '<label>구글 계정 (지메일)<input id="aEmail" type="email" placeholder="example@gmail.com" autocomplete="off"></label>' +
      '<label>이름<input id="aName" type="text" placeholder="파트장은 매장담당현황의 담당자 이름 그대로 (예: 최성규대리)" autocomplete="off"></label>' +
      '<label>역할<select id="aRole"><option value="safety">안전보건팀</option><option value="part">파트장</option></select></label>' +
      '<button class="btn" id="btnAdd" type="button">등록하기</button></div></section>' +
      '<section class="box"><h2>등록된 계정</h2><div id="aList" class="muted">불러오는 중…</div></section>';
    $('#btnAdd').onclick = function () {
      var email = $('#aEmail').value.trim().toLowerCase(), name = $('#aName').value.trim(), role = $('#aRole').value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('구글 계정을 정확히 입력해 주세요.'); return; }
      if (!name) { toast('이름을 입력해 주세요.'); return; }
      busy(true, '등록하는 중');
      db.collection('admins').doc(email).set({ role: role, name: name, addedAt: TS(), addedBy: me.email })
        .then(function () { busy(false); toast('등록했습니다.'); paneAdmins(pane); })
        .catch(function (e) { busy(false); toast('등록 오류: ' + (e.code || e)); });
    };
    db.collection('admins').get().then(function (s) {
      var el = $('#aList'); if (!el) return;
      if (s.empty) { el.textContent = '등록된 계정이 없습니다.'; return; }
      var rows = s.docs.map(function (d) { return { id: d.id, v: d.data() }; }).sort(function (a, b) { return (a.v.role + a.v.name).localeCompare(b.v.role + b.v.name, 'ko'); });
      el.className = '';
      el.innerHTML = '<ul class="alist">' + rows.map(function (x) {
        return '<li><div><b>' + esc(x.v.name) + '</b> <span class="tag' + (x.v.role === 'safety' ? ' dark' : '') + '">' + (x.v.role === 'safety' ? '안전보건팀' : '파트장') + '</span><br><small>' + esc(x.id) + '</small></div>' +
          '<button class="link red" type="button" data-del="' + esc(x.id) + '">삭제</button></li>';
      }).join('') + '</ul>';
      Array.prototype.forEach.call(el.querySelectorAll('[data-del]'), function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-del');
          if (!confirm(id + ' 계정을 삭제할까요?')) return;
          db.collection('admins').doc(id).delete().then(function () { toast('삭제했습니다.'); paneAdmins(pane); }).catch(function (e) { toast('삭제 오류: ' + (e.code || e)); });
        };
      });
    }).catch(function (e) { var el = $('#aList'); if (el) el.textContent = '불러오지 못했습니다 (' + (e.code || e) + ')'; });
  }

  // 홈 화면 앱 설치용
  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
})();
