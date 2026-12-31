/* 매장 위험성평가 · R2.0 점장 화면 (단계별 진행)
 * 로그인(매장 찾기 → 매장코드) → 홈 화면 추가 안내 → 내 매장(겸직) → 매장 홈 → 준비 → 1 계획
 * 2단계(둘러보기)부터는 R2.1 이후에 열림
 * 저장 위치: sites/{매장코드} (준비) · evals/{매장코드}-first 의 steps.plan (계획)
 */
window.MgrApp = function (RA) {
  'use strict';
  var db = RA.db, auth = RA.auth, esc = RA.esc, W = window.Wiz, PH = window.RAPhoto;
  var CFG = window.APP_CONFIG || {};
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };
  var COMMON = 19;
  var READY = 6; // 지금 열려 있는 단계 수 (준비 · 계획 · 둘러보기 · 의견 · 위험 · 고칠 방법)
  var STEP_NAME = ['우리 매장 정보', '계획 세우기', '근로자와 현장 둘러보기', '의견 모으기', '위험 정하기', '고칠 방법 정하기', '결과 알리기', '최종 제출', '고친 뒤 사진'];
  // 보유 설비 (표준 위험요인 목록 v0.3 · 항목 하나당 위험요인 1개 추가)
  var EQUIP = [['lcar', '🛒', 'L카'], ['roll', '📦', '롤테이너'], ['handcar', '🛻', '핸드카(대차)'], ['lift', '⬆️', '화물 리프트'], ['aerial', '🏗️', '고소작업대'],
    ['elev', '🛗', '엘리베이터'], ['escal', '↗️', '에스컬레이터'], ['ladder', '🪜', '사다리'], ['warehouse', '🏬', '창고'], ['rack', '🗄️', '창고 랙(선반)'],
    ['dock', '🚚', '하역장'], ['press', '♻️', '박스 압착기'], ['forklift', '🚜', '지게차']];
  var WORK = [['alone', '혼자 근무하는 시간이 있어요', ''], ['outside', '외부 창고로 상품을 옮겨요', '도로를 건너는 경우 등'], ['bank', '은행에 다녀와요', '매장 밖으로 나가요']];

  var want = false, ses = null, stores = [], pub = null, sel = null, fails = 0, lockUntil = 0, code = '', installEvt = null;
  var PS = null, PL = null; // 준비 · 계획 입력 중인 값
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; });

  function sesRef() { return db.collection('sessions').doc(auth.currentUser.uid); }
  function saveErr(e) { var c = (e && e.code) || e; return c === 'permission-denied' ? '저장 권한이 없어요. 안전보건팀에 알려 주세요. (보안 규칙 확인 필요)' : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. (' + c + ')'; }

  /* ---------- 날짜 ---------- */
  function pad(x) { return ('0' + x).slice(-2); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var m = String(s || '').split('-'); return new Date(+m[0], +m[1] - 1, +m[2]); }
  function today() { var t = new Date(); t.setHours(0, 0, 0, 0); return t; }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function diff(a, b) { return Math.round((parse(b) - parse(a)) / 864e5); } // b - a (일)
  function md(s) { var d = parse(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function dlabel(s) { return md(s) + ' (' + '일월화수목금토'.charAt(parse(s).getDay()) + ')'; }
  // 최초평가 기한: 신규 매장 = 오픈일 + 30일 · 기존 매장 = 안전보건팀이 정한 날 (config.js EXISTING_DUE)
  function deadline(s) {
    var t = ymd(today());
    if (s.open && /^\d{4}-\d{2}-\d{2}$/.test(s.open)) {
      var d = addDays(s.open, 30), left = diff(t, d);
      if (left >= -90) return { date: d, left: left, days: diff(s.open, t) + 1, existing: false };
    }
    if (CFG.EXISTING_DUE) return { date: CFG.EXISTING_DUE, left: diff(t, CFG.EXISTING_DUE), existing: true };
    return null;
  }
  function dueKick(s) {
    var dl = deadline(s);
    if (!dl) return '최초 위험성평가';
    if (dl.left < 0) return '기한 ' + md(dl.date) + ' · ' + (-dl.left) + '일 지났어요';
    if (dl.existing) return '기한 ' + md(dl.date) + ' · ' + dl.left + '일 남았어요';
    return '오픈 ' + dl.days + '일째 · 기한까지 ' + dl.left + '일';
  }

  /* ---------- 진행 상태 ---------- */
  function stepOf(s, k) { return (s._eval && s._eval.steps && s._eval.steps[k]) || {}; }
  function planOf(s) { return stepOf(s, 'plan'); }
  function prog(s) {
    var p = planOf(s), done = [!!s._site, !!p.done, !!stepOf(s, 'patrol').done, !!stepOf(s, 'pre').done,
      !!stepOf(s, 'decide').done && Rate.rated(s), !!stepOf(s, 'fix').done && Rate.fixOk(s), false, false, false];
    var next = done.indexOf(false); if (next < 0) next = done.length;
    return { done: done, next: next };
  }
  function opt(s, step, o) {
    o = o || {};
    o.step = step; o.done = prog(s).done; o.bar = s.name + ' · 최초 위험성평가';
    if (!o.x) o.x = function () { home(s, 'back'); };
    return o;
  }
  function kick(t) { return '<div class="kick">' + t + '</div>'; }
  function bars(pr) { return '<div class="sprog">' + pr.done.map(function (d, i) { return '<i class="' + (d ? 'd' : i === pr.next ? 'n' : '') + '"></i>'; }).join('') + '</div>'; }

  /* ---------- 시작 · 이어서 열기 ---------- */
  function start() {
    want = true;
    if (auth.currentUser && auth.currentUser.isAnonymous) { resume(); return; }
    RA.busy(true, '접속 준비 중');
    auth.signInAnonymously().catch(function (e) {
      RA.busy(false); want = false;
      var c = (e && e.code) || '';
      RA.homeMsg(c === 'auth/admin-restricted-operation' || c === 'auth/operation-not-allowed'
        ? 'Firebase 콘솔 → Authentication → 로그인 방법에서 <b>익명</b>을 사용 설정해 주세요.'
        : '접속 오류: ' + esc(c || e));
    });
  }
  function resume() {
    RA.busy(true, '불러오는 중');
    sesRef().get().then(function (d) {
      if (d.exists && d.data().group) { ses = d.data(); return loadStores().then(enter); }
      if (d.exists) return bindGroup(d.data()).then(enter);
      RA.busy(false);
      if (want) { want = false; W.open(); login1(); } else RA.home();
    }).catch(function () {
      RA.busy(false);
      if (ses) { logout('매장 점장 정보가 바뀌었습니다. 다시 로그인해 주세요.'); return; }
      if (want) { want = false; W.open(); login1(); } else RA.home();
    });
  }
  function bindGroup(s) {
    return db.collection('stores').doc(s.code).get().then(function (d) {
      var g = d.data().mgrGroup;
      return sesRef().set({ code: s.code, sid: s.sid, group: g, at: TS() }).then(function () { ses = { code: s.code, sid: s.sid, group: g }; return loadStores(); });
    });
  }
  function loadStores() {
    return db.collection('stores').where('mgrGroup', '==', ses.group).where('active', '==', true).get().then(function (q) {
      stores = q.docs.map(function (d) { return d.data(); }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
      if (!stores.length) throw new Error('none');
      return Promise.all(stores.map(function (s) {
        return Promise.all([
          db.collection('sites').doc(s.code).get().then(function (d) { s._site = d.exists ? d.data() : null; }).catch(function () { s._site = null; }),
          db.collection('evals').doc(s.code + '-first').get().then(function (d) { s._eval = d.exists ? d.data() : null; }).catch(function () { s._eval = null; })
        ]);
      }));
    }).then(function () { RA.busy(false); });
  }
  function enter() { RA.busy(false); W.open(); if (installed()) storesOrHome(); else install(); }
  function storesOrHome(dir) { if (stores.length === 1) home(stores[0], dir); else list(dir); }
  function logout(msg) {
    RA.busy(true, '로그아웃 중');
    var p = auth.currentUser ? sesRef().delete().catch(function () { }) : Promise.resolve();
    p.then(function () { RA.busy(false); ses = null; W.close(); if (msg) RA.setHomeMsg(msg); return auth.signOut(); });
  }
  function toFirst() { W.close(); auth.signOut(); }

  /* ---------- 로그인 ① 매장 찾기 ---------- */
  function login1(dir) {
    W.show(kick('처음 한 번만 해요') + '<h2>우리 매장을<br>찾아 주세요</h2><p class="d">매장 이름 <b>일부만</b> 적어도 돼요.</p>' +
      '<input class="fld left" id="q" type="search" placeholder="예: 상무" autocomplete="off" value="' + esc(sel ? sel.n : '') + '">' +
      '<div class="res" id="res"></div>' +
      '<button class="again" type="button" id="cAgain">▶ 따라 해 보기</button>' +
      W.foot({ prev: '처음으로' }),
      { step: -1, dir: dir, back: toFirst, after: function () { loadPub().then(function () { if (pub && pub.length && W.once('login')) coachLogin(); }); } });
    var q = W.$('#q');
    q.oninput = function () { sel = null; search(q.value); };
    W.$('#cAgain').onclick = function () { loadPub().then(coachLogin); };
    if (q.value) loadPub().then(function () { search(q.value); });
  }
  function loadPub() {
    if (pub) return Promise.resolve();
    var r = W.$('#res'); if (r) r.innerHTML = '<p class="hint">매장 목록을 불러오는 중…</p>';
    return db.collection('pub').doc('stores').get().then(function (d) {
      pub = d.exists ? (d.data().list || []) : [];
      var r2 = W.$('#res'); if (r2) r2.innerHTML = pub.length ? '' : '<p class="perr">매장 목록이 아직 없습니다. 안전보건팀에 문의해 주세요.</p>';
    }).catch(function (e) { var r3 = W.$('#res'); if (r3) r3.innerHTML = '<p class="perr">매장 목록을 불러오지 못했습니다 (' + esc(e.code || e) + ')</p>'; });
  }
  function norm(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  function search(text, demo) {
    var box = W.$('#res'); if (!box || !pub) return;
    var t = norm(text);
    if (!t) { box.innerHTML = ''; return; }
    var hit = pub.filter(function (x) { return norm(x.n).indexOf(t) >= 0; }).slice(0, 20);
    box.innerHTML = hit.length
      ? hit.map(function (x, i) { return '<button type="button" data-i="' + i + '"><b>' + esc(x.n) + '</b><small>' + esc(x.t || '') + '</small></button>'; }).join('')
      : '<p class="hint">찾는 매장이 없어요. 글자를 바꿔 보세요.</p>';
    if (demo) return; // 보여 주기 중에는 눌러도 넘어가지 않음
    W.$$('#res button').forEach(function (b) { b.onclick = function () { sel = hit[+b.getAttribute('data-i')]; login2(); }; });
  }
  function demoWord() {
    if (!pub || !pub.length) return '역';
    var n = pub[Math.floor(pub.length / 2)].n.replace(/점$/, '');
    return n.slice(0, Math.min(2, n.length));
  }
  function coachLogin() {
    var q = W.$('#q'); if (!q) return;
    W.spot(q, '<small>따라 해 보기</small>이 칸에 매장 이름을 <b>조금만</b> 적으면 아래에 목록이 나와요.',
      [['건너뛰기', W.closeCoach, 'g'], ['보여 주세요', demo]]);
    function demo() {
      W.closeCoach();
      var s = demoWord(), i = 0;
      q.value = ''; q.classList.add('on'); search('');
      var t = setInterval(function () {
        if (W.$('#q') !== q) { clearInterval(t); return; }
        q.value += s.charAt(i); i++;
        if (i < s.length) return;
        clearInterval(t);
        search(q.value, true);
        var b = W.$('#res button');
        setTimeout(function () {
          if (W.$('#q') !== q) return;
          W.spot(b || q, '<small>이렇게요!</small>목록에서 <b>우리 매장</b>을 누르면 돼요.<br>이제 직접 적어 볼까요?',
            [['직접 해 볼게요', function () { W.closeCoach(); q.value = ''; q.classList.remove('on'); search(''); q.focus(); }]]);
        }, 400);
      }, 450);
    }
  }

  /* ---------- 로그인 ② 매장코드 ---------- */
  function login2(dir) {
    code = '';
    W.show(kick(esc(sel.n)) + '<h2>매장코드를<br>눌러 주세요</h2><p class="d">매장담당현황에 있는 <b>매장 번호(5자리)</b>예요.<br>모르면 파트장님께 물어보세요.</p>' +
      '<div class="pin" id="pin"></div><p class="perr" id="perr"></p>' +
      '<div class="pad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(function (k) {
        return '<button type="button" data-k="' + k + '"' + (k === '' ? ' class="hid" tabindex="-1"' : k === '⌫' ? ' aria-label="지우기"' : '') + '>' + k + '</button>';
      }).join('') + '</div>' +
      W.foot({ prev: '이전', next: '들어가기', dis: true }),
      {
        step: -1, dir: dir, back: function () { login1('back'); },
        key: function (e) { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('⌫'); else if (e.key === 'Enter') doLogin(); }
      });
    drawPin();
    W.$$('.pad button').forEach(function (b) { b.onclick = function () { key(b.getAttribute('data-k')); }; });
    W.$('#wNext').onclick = doLogin;
  }
  function drawPin() {
    var n = Math.max(5, code.length), h = '';
    for (var i = 0; i < n; i++) h += '<i class="' + (code.charAt(i) ? 'f' : '') + '">' + (code.charAt(i) ? '●' : '') + '</i>';
    W.$('#pin').innerHTML = h;
    W.$('#wNext').disabled = code.length < 4;
  }
  function key(k) {
    if (!k) return;
    if (k === '⌫') code = code.slice(0, -1); else if (code.length < 6) code += k;
    W.$('#perr').textContent = '';
    drawPin();
  }
  function perr(m) { var e = W.$('#perr'); if (e) e.textContent = m; var p = W.$('#pin'); if (p) { p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake'); } }
  function doLogin() {
    if (Date.now() < lockUntil) { perr('여러 번 틀려서 1분 동안 쉬어요. 잠시 후 다시 해 주세요.'); return; }
    if (code.length < 4) return;
    RA.busy(true, '확인 중');
    sesRef().set({ code: code, sid: sel.s, group: '', at: TS() })
      .then(function () { return bindGroup({ code: code, sid: sel.s }); })
      .then(enter)
      .catch(function () {
        RA.busy(false); fails++;
        if (fails >= 5) { lockUntil = Date.now() + 60000; fails = 0; }
        code = ''; drawPin();
        perr('매장코드가 맞지 않아요. 다시 눌러 주세요.');
      });
  }

  /* ---------- 홈 화면에 추가 안내 ---------- */
  function installed() {
    try { if (localStorage.getItem('ra_inst')) return true; } catch (e) { }
    return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  function install(dir) {
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    W.show(kick('한 번만 해 두면 편해요') + '<h2>휴대폰 <em>홈 화면</em>에<br>앱처럼 놓아 둘까요?</h2><p class="d">다음부터 아이콘만 누르면 바로 열려요.</p>' +
      (installEvt && !ios ? '<button class="btn dark" type="button" id="iNow">바로 추가하기</button><p class="hint">안 되면 아래 방법대로 해 주세요</p>' : '') +
      '<div class="os"><button type="button" data-o="0">안드로이드</button><button type="button" data-o="1">아이폰</button></div><div class="howto" id="how"></div>' +
      '<div class="foot"><button class="btn ghost" type="button" id="iLater">나중에</button><button class="btn" type="button" id="iDone">추가했어요</button></div>',
      { step: -1, dir: dir, back: done });
    function os(n) {
      W.$$('.os button').forEach(function (b) { b.classList.toggle('sel', +b.getAttribute('data-o') === n); });
      W.$('#how').innerHTML = n === 0
        ? '1. 오른쪽 위 <b>⋮</b> 누르기 <small>(삼성 인터넷은 아래 <b>≡</b>)</small><br>2. <b>홈 화면에 추가</b> 또는 <b>앱 설치</b><br>3. <b>추가</b> 누르기'
        : '1. 사파리 아래 가운데 <b>공유 버튼(□↑)</b><br>2. 아래로 내려 <b>홈 화면에 추가</b><br>3. 오른쪽 위 <b>추가</b>';
    }
    function done() { try { localStorage.setItem('ra_inst', '1'); } catch (e) { } storesOrHome(); }
    W.$$('.os button').forEach(function (b) { b.onclick = function () { os(+b.getAttribute('data-o')); }; });
    os(ios ? 1 : 0);
    if (W.$('#iNow')) W.$('#iNow').onclick = function () {
      installEvt.prompt();
      installEvt.userChoice.then(function (c) { installEvt = null; if (c && c.outcome === 'accepted') done(); }).catch(function () { });
    };
    W.$('#iLater').onclick = done;
    W.$('#iDone').onclick = done;
  }

  /* ---------- 내 매장 (겸직) ---------- */
  function tagFor(s) {
    var dl = deadline(s);
    if (!dl) return '';
    if (dl.left < 0) return '<span class="tag r">기한 지남</span>';
    return '<span class="tag o">D-' + dl.left + '</span>';
  }
  function statusText(s) {
    var pr = prog(s), dl = deadline(s);
    if (pr.next === 0) return '시작 전' + (dl ? ' · 기한 ' + md(dl.date) : '');
    if (pr.next >= READY) return pr.next + '단계 ' + STEP_NAME[pr.next] + ' · 곧 열려요';
    return pr.next + '단계 ' + STEP_NAME[pr.next] + ' 차례';
  }
  function bottom() {
    return '<div class="blinks"><button type="button" class="link" id="bInst">홈 화면에 추가하는 방법</button>' +
      '<button type="button" class="link" id="bOut">이 기기에서 로그아웃</button></div>';
  }
  function bindBottom() {
    W.$('#bInst').onclick = function () { install(); };
    W.$('#bOut').onclick = function () { if (confirm('로그아웃하면 다음에 매장코드를 다시 넣어야 해요. 로그아웃할까요?')) logout(''); };
  }
  function list(dir) {
    W.show('<h2>' + esc(stores[0].mgr || '') + ' 점장님,<br><em>' + stores.length + '개 매장</em>을 맡고 계세요</h2><p class="d">평가할 매장을 눌러 주세요.</p>' +
      stores.map(function (s, i) {
        return '<button class="sc" type="button" data-i="' + i + '"><div class="t"><b>' + esc(s.name) + '</b>' + tagFor(s) + '</div>' +
          '<small>' + esc(statusText(s)) + '</small>' + bars(prog(s)) + '</button>';
      }).join('') + bottom(),
      { step: -1, dir: dir, back: null });
    W.$$('.sc').forEach(function (b) { b.onclick = function () { home(stores[+b.getAttribute('data-i')]); }; });
    bindBottom();
  }

  /* ---------- 매장 홈 ---------- */
  function home(s, dir) {
    var pr = prog(s), n = pr.next, multi = stores.length > 1, plan = planOf(s);
    var top = multi ? '<button class="link back" type="button" id="hList">‹ 내 매장</button>' : '';
    var html;
    if (n === 0) {
      html = top + kick(dueKick(s)) + '<h2>' + esc(s.name) + '<br><em>최초 위험성평가</em>를<br>시작해요</h2>' +
        '<p class="d">화면이 하나씩 안내해 드릴게요.<br>순서대로 <b>다음</b>만 누르시면 돼요.</p>' +
        '<div class="next"><small>이렇게 진행돼요</small><ul><li>준비 · 우리 매장 정보</li><li>계획 세우기</li><li>근로자와 둘러보기 · 의견 모으기</li><li>위험 정하기 · 고칠 방법</li><li>알리기 · 최종 제출</li></ul></div>' +
        '<div class="foot"><button class="btn" type="button" id="hGo">시작하기</button></div>' + bottom();
    } else {
      var rows = STEP_NAME.map(function (name, i) {
        var d = pr.done[i], open = i < READY, tags = '';
        if (i === 1 && d) {
          if (plan.notice !== 'done') tags = '<span class="tag r">근로자 안내 아직</span>';
          else if (!(plan.photos || []).length) tags = '<span class="tag r">안내 사진 필요</span>';
        }
        if (i === 2 && d && !(stepOf(s, 'patrol').photos || []).length) tags = '<span class="tag r">함께한 사진 필요</span>';
        if (i === 3 && d && !(stepOf(s, 'pre').photos || []).length) tags = '<span class="tag r">회의 사진 필요</span>';
        if (i === 4 && d && !(stepOf(s, 'decide').photos || []).length) tags = '<span class="tag r">회의 사진 필요</span>';
        if (i === 4 && !d && stepOf(s, 'decide').done) tags = '<span class="tag r">안 정한 항목 있음</span>';
        if (i === 5 && !d && stepOf(s, 'fix').done) tags = '<span class="tag r">새로 고칠 것 있음</span>';
        var cls = d ? 'd' : i === n ? 'n' : '';
        return '<button class="srow ' + cls + (open ? '' : ' off') + '" type="button" data-s="' + i + '"' + (open && (d || i === n) ? '' : ' disabled') + '>' +
          '<i>' + (d ? '✓' : i ? i : '준') + '</i><span><b>' + name + '</b>' + tags + '</span>' +
          '<em>' + (d ? '고치기' : i === n && open ? '할 차례' : open ? '' : '곧 열려요') + '</em></button>';
      }).join('');
      html = top + kick(dueKick(s)) + '<h2>' + esc(s.name) + '<br><em>' + (n < STEP_NAME.length ? (n ? n + '단계 ' : '') + STEP_NAME[n] : '모두 끝') + '</em> 차례예요</h2>' +
        '<div class="slist2">' + rows + '</div>' +
        (n < READY ? '<div class="foot"><button class="btn" type="button" id="hGo">이어서 하기</button></div>'
          : '<p class="hint">' + n + '단계 ' + STEP_NAME[n] + '는 다음 업데이트에서 열려요.</p>') + bottom();
    }
    W.show(html, { step: -1, dir: dir, back: multi ? function () { list('back'); } : null });
    if (W.$('#hList')) W.$('#hList').onclick = function () { list('back'); };
    if (W.$('#hGo')) W.$('#hGo').onclick = function () { goStep(s, n); };
    W.$$('.srow').forEach(function (b) { b.onclick = function () { goStep(s, +b.getAttribute('data-s')); }; });
    bindBottom();
  }
  function goStep(s, i) {
    if (i === 0) { PS = prepState(s); prep1(s); return; }
    if (i === 1) { plan1(s); return; }
    if (i === 2) { Tour.start2(s); return; }
    if (i === 3) { Tour.start3(s); return; }
    if (i === 4) { Rate.start4(s); return; }
    if (i === 5) { Rate.start5(s); return; }
  }

  /* ---------- 준비 · 우리 매장 정보 (sites/{매장코드}) ---------- */
  function prepState(s) {
    var st = s._site || {}, first = !s._site;
    return {
      regular: st.regular != null ? st.regular : 0, partTime: st.partTime != null ? st.partTime : 0,
      floors: st.floors || '', equip: (st.equip || (first && s.wh > 0 ? ['warehouse', 'rack'] : [])).slice(),
      work: (st.work || []).slice(), accident: s._site ? st.accident === true : null, accidentText: st.accidentText || '',
      pre: first && s.wh > 0
    };
  }
  function stepper(id, label, sub, v) {
    return '<div class="step"><b>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</b><span class="sp">' +
      '<button type="button" data-t="' + id + '" data-d="-1" aria-label="빼기">−</button>' +
      '<input id="' + id + '" class="v" type="number" inputmode="numeric" min="0" max="999" value="' + v + '">' +
      '<button type="button" data-t="' + id + '" data-d="1" aria-label="더하기">+</button></span></div>';
  }
  function num(id) { var v = parseInt(W.$('#' + id).value, 10); return isFinite(v) ? Math.max(0, Math.min(999, v)) : 0; }
  function prep1(s, dir) {
    W.show(kick('준비 · 우리 매장 정보') + '<h2>우리 매장에서<br>몇 명이 일하나요?</h2><p class="d">점장님은 빼고 세어 주세요.</p>' +
      stepper('a', '정규직', '', PS.regular) + stepper('b', '단시간 근로자', '아르바이트 포함', PS.partTime) +
      '<p class="hint">없으면 0으로 두세요</p>' + W.foot({ prev: '이전', next: '다음' }),
      opt(s, 0, { dir: dir, back: function () { home(s, 'back'); } }));
    W.$$('.sp button').forEach(function (b) {
      b.onclick = function () { var id = b.getAttribute('data-t'); W.$('#' + id).value = Math.max(0, Math.min(999, num(id) + (+b.getAttribute('data-d')))); };
    });
    W.$('#wNext').onclick = function () { PS.regular = num('a'); PS.partTime = num('b'); prep2(s); };
  }
  function prep2(s, dir) {
    W.show(kick('준비 · 우리 매장 정보') + '<h2>매장이<br>몇 층인가요?</h2>' +
      '<div class="choice one"><button type="button" data-v="single">한 층이에요</button><button type="button" data-v="multi">두 층 이상이에요<small>매장 안에 계단이 있어요</small></button></div>' +
      W.foot({ prev: '이전', next: '다음', dis: !PS.floors }),
      opt(s, 0, { dir: dir, back: function () { prep1(s, 'back'); } }));
    pickOne('.choice.one', PS.floors, function (v) { PS.floors = v; });
    W.$('#wNext').onclick = function () { prep3(s); };
  }
  function pickOne(sel, val, set) {
    W.$$(sel + ' button').forEach(function (b) {
      if (b.getAttribute('data-v') === val) b.classList.add('sel');
      b.onclick = function () {
        W.$$(sel + ' button').forEach(function (x) { x.classList.remove('sel'); });
        b.classList.add('sel'); set(b.getAttribute('data-v'));
        var n = W.$('#wNext'); if (n) n.disabled = false;
      };
    });
  }
  function prep3(s, dir) {
    W.show(kick('준비 · 우리 매장 정보') + '<h2 class="sm">우리 매장에 있는 것을<br>모두 눌러 주세요</h2>' +
      '<div class="grid3">' + EQUIP.map(function (e) {
        return '<button type="button" data-v="' + e[0] + '"' + (PS.equip.indexOf(e[0]) >= 0 ? ' class="sel"' : '') + '><span>' + e[1] + '</span>' + e[2] + '</button>';
      }).join('') + '</div>' +
      (PS.pre ? '<p class="hint">창고 평수가 있어서 <b>창고 · 창고 랙</b>은 미리 눌러 뒀어요</p>' : '<p class="hint">없으면 그냥 <b>다음</b>을 누르세요</p>') +
      W.foot({ prev: '이전', next: '다음' }),
      opt(s, 0, { dir: dir, back: function () { prep2(s, 'back'); } }));
    W.$$('.grid3 button').forEach(function (b) { b.onclick = function () { b.classList.toggle('sel'); }; });
    W.$('#wNext').onclick = function () {
      PS.equip = EQUIP.map(function (e) { return e[0]; }).filter(function (k) { var b = W.$('.grid3 [data-v="' + k + '"]'); return b && b.classList.contains('sel'); });
      prep4(s);
    };
  }
  function prep4(s, dir) {
    W.show(kick('준비 · 우리 매장 정보') + '<h2>이런 일이<br>있나요?</h2><p class="d">있는 것만 눌러 주세요. 없으면 그냥 <b>다음</b>.</p>' +
      '<div class="choice many">' + WORK.map(function (w) {
        return '<button type="button" data-v="' + w[0] + '"' + (PS.work.indexOf(w[0]) >= 0 ? ' class="sel"' : '') + '>' + w[1] + (w[2] ? '<small>' + w[2] + '</small>' : '') + '</button>';
      }).join('') + '</div>' + W.foot({ prev: '이전', next: '다음' }),
      opt(s, 0, { dir: dir, back: function () { prep3(s, 'back'); } }));
    W.$$('.choice.many button').forEach(function (b) { b.onclick = function () { b.classList.toggle('sel'); }; });
    W.$('#wNext').onclick = function () {
      PS.work = WORK.map(function (w) { return w[0]; }).filter(function (k) { return W.$('.choice.many [data-v="' + k + '"]').classList.contains('sel'); });
      prep5(s);
    };
  }
  function prep5(s, dir) {
    var v = PS.accident === true ? '1' : PS.accident === false ? '0' : '';
    W.show(kick('준비 · 우리 매장 정보') + '<h2>최근 3년 동안<br>다치거나 다칠 뻔한 일이<br>있었나요?</h2>' +
      '<div class="choice one"><button type="button" data-v="0">없어요</button><button type="button" data-v="1">있어요<small>한 줄로 적어 주세요</small></button></div>' +
      '<textarea class="fld left ta" id="acc" maxlength="300" placeholder="예: 25년 3월 창고 랙에서 박스가 떨어짐"' + (v === '1' ? '' : ' hidden') + '>' + esc(PS.accidentText) + '</textarea>' +
      W.foot({ prev: '이전', next: '저장하기', dis: !v }),
      opt(s, 0, { dir: dir, back: function () { PS.accidentText = W.$('#acc').value; prep4(s, 'back'); } }));
    pickOne('.choice.one', v, function (x) { PS.accident = x === '1'; W.$('#acc').hidden = x !== '1'; if (x === '1') W.$('#acc').focus(); });
    W.$('#wNext').onclick = function () { PS.accidentText = W.$('#acc').value.trim(); savePrep(s); };
  }
  function savePrep(s) {
    var data = {
      code: s.code, regular: PS.regular, partTime: PS.partTime, floors: PS.floors, equip: PS.equip, work: PS.work,
      accident: PS.accident === true, accidentText: PS.accident === true ? PS.accidentText.slice(0, 300) : '',
      by: String((s._site && s._site.by) || s.mgr || '점장').slice(0, 20), uid: auth.currentUser.uid, updatedAt: TS()
    };
    var ref = db.collection('sites').doc(s.code);
    RA.busy(true, '저장하는 중');
    ref.set(data).then(function () { return ref.get(); }).then(function (d) {
      s._site = d.data(); RA.busy(false); prepDone(s);
    }).catch(function (e) { RA.busy(false); RA.toast(saveErr(e)); });
  }
  function prepDone(s) {
    var add = PS.equip.length + PS.work.length + (PS.floors === 'multi' ? 1 : 0), again = prog(s).done[1];
    W.cele(opt(s, again ? 0 : 1, {
      title: '준비가 끝났어요!',
      msg: '우리 매장 평가표가 <b>' + (COMMON + add) + '개 항목</b>으로 만들어졌어요.<br>공통 ' + COMMON + '개 + 우리 매장 ' + add + '개',
      kick: again ? '' : '다음 · 1단계', next: again ? '' : '계획 세우기', list: ['언제까지 끝낼지 정하고', '근로자들에게 평가를 알려요'],
      btn: again ? '매장 홈으로' : '계획 세우기',
      go: again ? function () { home(s); } : function () { plan1(s); },
      back: function () { home(s, 'back'); }
    }));
  }

  /* ---------- 1 계획 세우기 (evals/{매장코드}-first · steps.plan) ---------- */
  function range(s) {
    var t = ymd(today()), dl = deadline(s);
    return { min: t, max: dl && dl.left >= 0 ? dl.date : addDays(t, dl ? 30 : 60), dl: dl };
  }
  function plan1(s, dir) {
    var plan = planOf(s), dl = deadline(s);
    PL = { due: plan.due || '', start: plan.start || ymd(today()), month: '' };
    W.show(kick('1단계 · 계획 세우기') + '<h2>언제까지<br>끝낼까요?</h2><p class="d">' +
      (dl ? (dl.existing ? '안전보건팀이 정한 기한은 <b>' + md(dl.date) + '</b>이에요.' : '최초평가는 <b>오픈 후 30일 안</b>에 끝내야 해요.<br>기한은 <b>' + md(dl.date) + '</b>이에요.') : '끝낼 날짜를 정해 주세요. 보통 <b>1~2주</b>면 돼요.') + '</p>' +
      (dl && dl.left < 0 ? '<div class="wwarn">기한이 ' + (-dl.left) + '일 지났어요. 되도록 빨리 끝내 주세요.</div>' : '') +
      '<button class="fld ' + (PL.due ? 'on' : 'empty') + '" type="button" id="f1">' + (PL.due ? dlabel(PL.due) : '날짜를 골라 주세요') + '</button>' +
      '<div id="calbox"></div><p class="hint" id="h1"></p>' +
      '<button class="again" type="button" id="cAgain">▶ 따라 해 보기</button>' +
      W.foot({ prev: '이전', next: '다음', dis: !PL.due }),
      opt(s, 1, { dir: dir, back: function () { home(s, 'back'); }, after: function () { if (W.once('plan')) coachPlan(s); } }));
    W.$('#f1').onclick = function () { openCal(s, false); };
    W.$('#cAgain').onclick = function () { coachPlan(s); };
    W.$('#wNext').onclick = function () {
      if (!PL.due) return;
      savePlan(s, { due: PL.due, start: PL.start }).then(function () { plan2(s); }).catch(function () { });
    };
  }
  function openCal(s, demo, month) {
    var rg = range(s), base = month || PL.month || (PL.due || rg.min).slice(0, 7);
    // 이번 달에 고를 수 있는 날이 7일도 안 남았으면 다음 달부터 보여 줌
    if (!month && !PL.month && !PL.due) {
      var mEnd = new Date(+base.slice(0, 4), +base.slice(5, 7), 0), last = ymd(mEnd) < rg.max ? ymd(mEnd) : rg.max;
      if (diff(rg.min, last) < 6 && rg.max.slice(0, 7) > base) { var nx = new Date(mEnd.getFullYear(), mEnd.getMonth() + 1, 1); base = nx.getFullYear() + '-' + pad(nx.getMonth() + 1); }
    }
    PL.month = base;
    var y = +base.slice(0, 4), m = +base.slice(5, 7), first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate();
    var prevOk = base > rg.min.slice(0, 7), nextOk = base < rg.max.slice(0, 7), t = ymd(today());
    var h = '<div class="cal"><div class="ch"><button type="button" data-m="-1"' + (prevOk ? '' : ' disabled') + '>‹</button><b>' + y + '년 ' + m + '월</b>' +
      '<button type="button" data-m="1"' + (nextOk ? '' : ' disabled') + '>›</button></div><div class="cg">' +
      '일월화수목금토'.split('').map(function (x) { return '<span class="h">' + x + '</span>'; }).join('');
    for (var i = 0; i < first.getDay(); i++) h += '<span></span>';
    for (var d = 1; d <= days; d++) {
      var k = y + '-' + pad(m) + '-' + pad(d), c = [];
      if (k < rg.min || k > rg.max) c.push('x');
      if (rg.dl && k === rg.dl.date) c.push('dl');
      if (k === PL.due) c.push('pk');
      if (k === t) c.push('td');
      h += '<span data-d="' + k + '" class="' + c.join(' ') + '">' + d + '</span>';
    }
    var box = W.$('#calbox');
    box.innerHTML = h + '</div></div>' + (rg.dl && rg.dl.left >= 0 ? '<p class="calnote"><i class="dlm"></i> 빨간 점선 = 기한</p>' : '');
    if (demo) return;
    W.$$('.cal [data-m]').forEach(function (b) {
      b.onclick = function () { var mm = new Date(y, m - 1 + (+b.getAttribute('data-m')), 1); openCal(s, false, mm.getFullYear() + '-' + pad(mm.getMonth() + 1)); };
    });
    W.$$('.cal [data-d]').forEach(function (e) {
      if (e.classList.contains('x')) return;
      e.onclick = function () { pick(s, e.getAttribute('data-d')); };
    });
  }
  function pick(s, k) {
    PL.due = k;
    W.$$('.cal .pk').forEach(function (x) { x.classList.remove('pk'); });
    var e = W.$('.cal [data-d="' + k + '"]'); if (e) e.classList.add('pk');
    var f = W.$('#f1'); f.textContent = dlabel(k); f.classList.remove('empty'); f.classList.add('on');
    var dl = deadline(s), left = dl && dl.left >= 0 ? diff(k, dl.date) : -1;
    W.$('#h1').innerHTML = left > 0 ? '좋아요! 기한 <b>' + left + '일 전</b>에 끝내는 계획이에요.' : left === 0 ? '기한 날에 끝내는 계획이에요. <b>조금 앞당기면</b> 더 좋아요.' : '좋아요! <b>' + (diff(ymd(today()), k) + 1) + '일 동안</b> 하는 계획이에요.';
    W.$('#wNext').disabled = false;
  }
  function coachPlan(s) {
    var f = W.$('#f1'); if (!f) return;
    var rg = range(s), saved = { due: PL.due, month: PL.month };
    var demoDate = rg.dl && rg.dl.left >= 2 ? addDays(rg.dl.date, -2) : addDays(rg.min, Math.min(7, diff(rg.min, rg.max)));
    W.$('#calbox').innerHTML = '';
    W.spot(f, '<small>따라 해 보기</small>이 칸을 누르면 달력이 나와요.<br>' + (rg.dl && rg.dl.left >= 0 ? '빨간 점선이 <b>기한</b>이에요. 그 전 날짜를 고르면 돼요.' : '끝낼 날짜를 누르면 돼요.'),
      [['건너뛰기', W.closeCoach, 'g'], ['보여 주세요', demo]]);
    function demo() {
      W.hideTip();
      var r = W.rect(f);
      W.finger(r.l + r.w / 2 - 14, r.t + 14);
      setTimeout(W.tap, 900);
      setTimeout(function () {
        if (W.$('#f1') !== f) return;
        PL.due = ''; openCal(s, true, demoDate.slice(0, 7));
        var cal = W.$('.cal'), rc = W.rect(cal);
        W.spotRect({ l: Math.min(r.l, rc.l), t: r.t, w: Math.max(r.w, rc.w), h: rc.t + rc.h - r.t });
        var tg = W.$('.cal [data-d="' + demoDate + '"]'), rt = W.rect(tg);
        setTimeout(function () { W.finger(rt.l + rt.w / 2 - 12, rt.t + rt.h / 2 - 6); }, 500);
        setTimeout(function () { W.tap(); tg.classList.add('pk'); f.textContent = dlabel(demoDate); f.classList.remove('empty'); f.classList.add('on'); }, 1500);
        setTimeout(function () {
          W.fingerHide();
          W.tip('<small>이렇게요!</small>날짜를 누르면 끝이에요.<br>이제 <b>직접</b> 골라 볼까요?', [['직접 해 볼게요', reset]]);
        }, 2300);
      }, 1300);
    }
    function reset() {
      W.closeCoach();
      PL.due = saved.due; PL.month = saved.month;
      f.textContent = PL.due ? dlabel(PL.due) : '날짜를 골라 주세요';
      f.classList.toggle('on', !!PL.due); f.classList.toggle('empty', !PL.due);
      W.$('#calbox').innerHTML = ''; W.$('#h1').innerHTML = '';
      if (!PL.due) openCal(s, false);
    }
  }
  function plan2(s, dir) {
    var plan = planOf(s), pbox = null;
    PL.notice = plan.notice || '';
    W.show(kick('1단계 · 계획 세우기') + '<h2>근로자들에게<br><em>안내</em>를 했나요?</h2>' +
      '<div class="script">"이번에 우리 매장 위험성평가를 해요. 같이 매장을 돌면서 위험한 곳을 찾고, 의견을 듣고, 고칠 방법을 정할 거예요. 휴대폰으로 QR을 찍어 참여해 주세요."</div>' +
      '<div class="choice one"><button type="button" data-v="done">네, 안내했어요</button><button type="button" data-v="later">아직이에요<small>둘러보기 할 때 모아서 알려 주세요</small></button></div>' +
      '<div class="psec" id="nSec"' + (PL.notice === 'done' ? '' : ' hidden') + '><b>안내하는 모습 사진</b><small>지금 못 찍으면 나중에 올려도 돼요. <br>최종 제출 전에는 꼭 있어야 해요.</small><div id="nBox"></div></div>' +
      W.foot({ prev: '이전', next: '계획 저장', dis: !PL.notice }),
      opt(s, 1, { dir: dir, back: function () { plan1(s, 'back'); } }));
    pickOne('.choice.one', PL.notice, function (v) {
      PL.notice = v; W.$('#nSec').hidden = v !== 'done';
      if (v === 'done' && !pbox) pbox = photos();
    });
    function photos() {
      return PH.box(W.$('#nBox'), { code: s.code, step: 'notice', ids: plan.photos || [], onChange: function (ids) { return savePlan(s, { photos: ids }, true); } });
    }
    if (PL.notice === 'done') pbox = photos();
    W.$('#wNext').onclick = function () {
      if (pbox && pbox.busy()) { RA.toast('사진을 올리는 중이에요. 잠시만 기다려 주세요.'); return; }
      var was = planOf(s).notice === 'done';
      var patch = { notice: PL.notice, done: true, at: TS() };
      if (PL.notice === 'done' && !was) patch.noticeAt = TS();
      if (PL.notice !== 'done') patch.noticeAt = null;
      savePlan(s, patch).then(function () { planDone(s); }).catch(function () { });
    };
  }
  // 계획 저장 (평가 문서가 없으면 새로 만듦) · quiet = 사진 저장처럼 화면을 가리지 않음
  function savePlan(s, patch, quiet) { return saveStep(s, 'plan', patch, quiet); }
  function saveStep(s, key, patch, quiet) { var st = {}; st[key] = patch; return saveDoc(s, { steps: st }, quiet); }
  // 평가 문서 저장 (없으면 새로 만듦) · patch 예: { steps: { patrol: {...} } } · { custom: [...] }
  function saveDoc(s, patch, quiet) {
    var ref = db.collection('evals').doc(s.code + '-first'), uid = auth.currentUser.uid, w, data;
    if (!quiet) RA.busy(true, '저장하는 중');
    data = { uid: uid, updatedAt: TS(), equip: siteKeys(s._site) };
    Object.keys(patch).forEach(function (k) { data[k] = patch[k]; });
    if (!s._eval) { data.code = s.code; data.kind = 'first'; data.status = 'draft'; data.by = String(s.mgr || '점장').slice(0, 20); data.items = {}; data.createdAt = TS(); w = ref.set(data); }
    else w = ref.set(data, { merge: true });
    return w.then(function () { return ref.get(); }).then(function (d) { s._eval = d.data(); RA.busy(false); })
      .catch(function (e) { RA.busy(false); RA.toast(saveErr(e)); throw e; });
  }
  function planDone(s) {
    var plan = planOf(s), msg;
    if (plan.notice !== 'done') msg = '근로자 안내는 <b>둘러보기 할 때</b> 모아서 해 주세요.';
    else if (!(plan.photos || []).length) msg = '안내 사진은 <b>나중에</b> 매장 홈에서 올려도 돼요.';
    else msg = '이제 위험성평가를 하기 전에,<br><b>근로자와 함께 현장을 둘러볼</b> 차례예요.';
    W.cele(opt(s, 2, {
      title: '계획을 세웠어요!', msg: msg,
      kick: '다음 · 2단계', next: '근로자와 현장 둘러보기',
      list: ['근무 중인 근로자를 모아 주세요', 'QR을 띄우면 휴대폰으로 참여 기록을 남겨요', '구역을 하나씩 같이 둘러봐요'],
      btn: '둘러보기 시작', go: function () { Tour.start2(s); },
      btn2: '나중에 할게요', go2: function () { home(s); }, back: function () { home(s, 'back'); }
    }));
  }

  function siteKeys(site) { return ((site && site.equip) || []).concat((site && site.work) || []).concat(site && site.floors === 'multi' ? ['multi'] : []).slice(0, 30); }
  var Tour = window.TourApp({ W: W, PH: PH, RA: RA, db: db, esc: esc, TS: TS, kick: kick, opt: opt, home: home, planOf: planOf, saveStep: saveStep, saveDoc: saveDoc, next4: function (s) { Rate.start4(s); } });
  var Rate = window.RateApp({ W: W, PH: PH, RA: RA, db: db, esc: esc, TS: TS, kick: kick, opt: opt, home: home, saveStep: saveStep, saveDoc: saveDoc, Tour: Tour });

  return { start: start, resume: resume };
};
