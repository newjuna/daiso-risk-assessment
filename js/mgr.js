/* 매장 위험성평가 · R1.2 점장 화면
 * - 로그인: 매장명 검색 → 매장코드 입력 (처음 한 번만, 이 기기에 기억)
 * - 내 매장: 겸직 매장까지 모두 표시, 눌러서 전환
 * - 사업장 정보 등록: 근로자 수, 매장 구조, 보유 설비, 근무 형태, 최근 3년 재해
 */
window.MgrApp = function (RA) {
  'use strict';
  var db = RA.db, auth = RA.auth, esc = RA.esc;
  var $ = function (s) { return document.querySelector(s); };
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };

  // 선택 항목 (표준 위험요인 목록 v0.3 · 항목 하나당 위험요인 1개 추가)
  var EQUIP = [
    ['운반 장비', [['lcar', 'L카'], ['roll', '롤테이너'], ['handcar', '핸드카(대차)']]],
    ['승강 설비', [['lift', '화물용 리프트'], ['aerial', '고소작업대(렌탈)'], ['elev', '엘리베이터'], ['escal', '에스컬레이터']]],
    ['높은 곳 작업', [['ladder', '사다리']]],
    ['시설', [['warehouse', '창고'], ['rack', '창고 랙(선반)'], ['dock', '하역장(차량 접안)']]],
    ['기타 설비', [['press', '박스 압착기'], ['forklift', '지게차']]]
  ];
  var WORK = [['alone', '혼자 근무하는 시간이 있음'], ['outside', '외부 창고로 상품 이동 (도로 횡단 등)'], ['bank', '은행 업무 (매장 밖 이동)']];
  var COMMON = 19;

  var want = false, ses = null, stores = [], pub = null, sel = null, fails = 0, lockUntil = 0, saved = '';

  function sesRef() { return db.collection('sessions').doc(auth.currentUser.uid); }
  function fmtDate(ts) { if (!ts || !ts.toDate) return ''; var d = ts.toDate(); return (d.getMonth() + 1) + '/' + d.getDate(); }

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
      if (d.exists && d.data().group) { ses = d.data(); return loadHome(); }
      if (d.exists) return bindGroup(d.data());
      RA.busy(false);
      if (want) renderLogin(); else RA.home();
    }).catch(function () { RA.busy(false); if (want) renderLogin(); else RA.home(); });
  }

  /* ---------- 로그인 ---------- */
  function renderLogin(msg) {
    want = false;
    RA.view.innerHTML =
      '<button class="link back" type="button" id="mBack">‹ 처음으로</button>' +
      '<h1>점장 <em>로그인</em></h1>' +
      '<p class="desc">처음 한 번만 입력하면 다음부터 바로 열립니다.</p>' +
      '<label class="fl" for="mQ">매장 검색</label>' +
      '<input id="mQ" class="inp" type="search" placeholder="매장명 일부 (예: 용호)" autocomplete="off" value="' + esc(sel ? sel.n : '') + '">' +
      '<div id="mRes" class="pick"></div>' +
      '<label class="fl" for="mCode">매장코드</label>' +
      '<input id="mCode" class="inp code" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="●●●●●" autocomplete="off">' +
      '<p class="muted">매장코드는 매장담당현황의 5자리 번호입니다. 모르면 파트장에게 물어보세요.</p>' +
      (msg ? '<p class="help show">' + msg + '</p>' : '') +
      '<button class="btn" id="mGo" type="button">들어가기</button>';
    $('#mBack').onclick = function () { auth.signOut(); };
    $('#mGo').onclick = doLogin;
    $('#mCode').onkeydown = function (e) { if (e.key === 'Enter') doLogin(); };
    var q = $('#mQ');
    q.oninput = function () { sel = null; search(q.value); };
    if (pub) return;
    $('#mRes').innerHTML = '<p class="muted">매장 목록을 불러오는 중…</p>';
    db.collection('pub').doc('stores').get().then(function (d) {
      pub = d.exists ? (d.data().list || []) : [];
      $('#mRes') && ($('#mRes').innerHTML = pub.length ? '' : '<p class="help show">매장 목록이 아직 없습니다. 안전보건팀에 문의해 주세요.</p>');
      if (q.value && !sel) search(q.value);
    }).catch(function (e) { $('#mRes') && ($('#mRes').innerHTML = '<p class="help show">매장 목록을 불러오지 못했습니다 (' + esc(e.code || e) + ')</p>'); });
  }
  function norm(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  function search(text) {
    var box = $('#mRes'); if (!box || !pub) return;
    var t = norm(text);
    if (t.length < 1) { box.innerHTML = ''; return; }
    var hit = pub.filter(function (x) { return norm(x.n).indexOf(t) >= 0; }).slice(0, 20);
    box.innerHTML = hit.length
      ? hit.map(function (x, i) { return '<button type="button" data-i="' + i + '"><b>' + esc(x.n) + '</b><small>' + esc(x.t || '') + '</small></button>'; }).join('')
      : '<p class="muted">찾는 매장이 없습니다.</p>';
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
      b.onclick = function () { sel = hit[+b.getAttribute('data-i')]; $('#mQ').value = sel.n; box.innerHTML = ''; $('#mCode').focus(); };
    });
  }
  function doLogin() {
    if (Date.now() < lockUntil) { RA.toast('잠시 후 다시 시도해 주세요.'); return; }
    var code = $('#mCode').value.replace(/\D/g, '');
    if (!sel) { RA.toast('매장을 검색해서 목록에서 골라 주세요.'); return; }
    if (code.length < 4) { RA.toast('매장코드를 입력해 주세요.'); return; }
    RA.busy(true, '확인 중');
    sesRef().set({ code: code, sid: sel.s, group: '', at: TS() })
      .then(function () { return bindGroup({ code: code, sid: sel.s }); })
      .catch(function () {
        RA.busy(false); fails++;
        if (fails >= 5) { lockUntil = Date.now() + 60000; fails = 0; }
        renderLogin('매장명과 매장코드가 맞지 않습니다. 점장이 공석인 매장은 파트장이 평가합니다.');
      });
  }
  function bindGroup(s) {
    return db.collection('stores').doc(s.code).get().then(function (d) {
      var g = d.data().mgrGroup;
      return sesRef().set({ code: s.code, sid: s.sid, group: g, at: TS() }).then(function () { ses = { code: s.code, sid: s.sid, group: g }; return loadHome(); });
    });
  }
  function logout(msg) {
    RA.busy(true, '로그아웃 중');
    sesRef().delete().catch(function () {}).then(function () { RA.busy(false); if (msg) RA.setHomeMsg(msg); return auth.signOut(); });
  }

  /* ---------- 내 매장 ---------- */
  function loadHome() {
    return db.collection('stores').where('mgrGroup', '==', ses.group).where('active', '==', true).get().then(function (q) {
      stores = q.docs.map(function (d) { return d.data(); }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
      if (!stores.length) throw new Error('none');
      return Promise.all(stores.map(function (s) {
        return Promise.all([
          db.collection('sites').doc(s.code).get().then(function (d) { s._site = d.exists ? d.data() : null; }).catch(function () { s._site = null; }),
          db.collection('evals').doc(s.code + '-first').get().then(function (d) { s._eval = d.exists ? d.data() : null; }).catch(function () { s._eval = null; })
        ]);
      }));
    }).then(function () { RA.busy(false); renderHome(); })
      .catch(function () { RA.busy(false); logout('매장 점장 정보가 바뀌었습니다. 다시 로그인해 주세요.'); });
  }
  function due(open) {
    if (!open) return null;
    var o = new Date(open + 'T00:00:00'), d = new Date(o.getTime() + 30 * 864e5), t = new Date();
    t.setHours(0, 0, 0, 0);
    var left = Math.round((d - t) / 864e5);
    if (left < -90) return null;
    return { date: d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2), left: left };
  }
  function renderHome() {
    var name = stores[0].mgr || '';
    RA.view.innerHTML =
      '<h1>' + esc(name) + ' 점장님,<br>' + (stores.length > 1 ? '<em>' + stores.length + '개 매장</em>을 맡고 계세요' : '<em>안녕하세요</em>') + '</h1>' +
      (saved ? '<div class="okbox"><b>' + esc(saved) + ' 사업장 정보를 저장했습니다.</b><br>매장을 다시 눌러 ② 위험성평가표를 진행해 주세요.</div>' : '') +
      '<p class="desc">매장을 눌러 ① 사업장 정보 → ② 위험성평가표 순서로 진행해 주세요.</p>' +
      '<div class="slist">' + stores.map(function (s, i) {
        var dd = due(s.open), st = s._site;
        var dueTxt = dd ? '최초평가 기한 ' + dd.date + (dd.left >= 0 ? ' (D-' + dd.left + ')' : ' (' + (-dd.left) + '일 지남)') : '기존 매장 · 기한은 안전보건팀 안내';
        return '<button class="scard" type="button" data-i="' + i + '">' +
          '<div class="top"><b>' + esc(s.name) + '</b>' + (dd ? '<span class="dday' + (dd.left < 0 ? ' over' : '') + '">' + (dd.left >= 0 ? 'D-' + dd.left : '기한 지남') + '</span>' : '') + '</div>' +
          '<small>' + esc(s.type) + ' · ' + esc(s.team) + ' · ' + dueTxt + '</small>' +
          '<div class="stat"><span class="tag' + (st ? ' dark' : ' red') + '">사업장 정보 ' + (st ? '등록 ' + fmtDate(st.updatedAt) : '미등록') + '</span>' + evalTag(s) + '</div>' +
          '</button>';
      }).join('') + '</div>' +
      '<button class="link out" type="button" id="mOut">이 기기에서 로그아웃</button>';
    saved = '';
    Array.prototype.forEach.call(document.querySelectorAll('.scard'), function (b) { b.onclick = function () { renderStore(stores[+b.getAttribute('data-i')]); }; });
    $('#mOut').onclick = function () { if (confirm('로그아웃하면 다음에 매장코드를 다시 입력해야 합니다. 로그아웃할까요?')) logout(''); };
    window.scrollTo(0, 0);
  }

  /* ---------- 매장 메뉴 (R1.3) ---------- */
  var Eval = window.EvalApp ? window.EvalApp(RA) : null;
  var Meet = window.MeetApp ? window.MeetApp(RA) : null;
  function evalTag(s) {
    if (!s._site || !Eval) return '<span class="tag">위험성평가 · 사업장 정보 먼저</span>';
    var m = Eval.summary(s._site, s._eval);
    if (!s._eval) return '<span class="tag red">위험성평가 미착수 · ' + m.total + '개 항목</span>';
    return '<span class="tag' + (m.done === m.total ? ' dark' : ' red') + '">위험성평가 ' + m.done + '/' + m.total + (m.act ? ' · 조치 필요 ' + m.act : '') + '</span>';
  }
  function renderStore(s) {
    var st = s._site;
    RA.view.innerHTML =
      '<button class="link back" type="button" id="oBack">‹ 내 매장</button>' +
      '<h1>' + esc(s.name) + '</h1>' +
      '<p class="desc">' + esc(s.type) + ' · ' + esc(s.team) + '</p>' +
      '<div class="cards">' +
      '<button class="card' + (st ? '' : ' main') + '" type="button" id="oSite"><b>① 사업장 정보</b><small>' + (st ? '등록됨 · 고칠 때 누르세요' : '먼저 등록해 주세요 · 근로자 수, 설비, 근무 형태') + '</small></button>' +
      '<button class="card' + (st ? ' main' : '') + '" type="button" id="oEval"' + (st && Eval ? '' : ' disabled') + '><b>② 위험성평가표</b><small>' +
      (st ? evalTag(s).replace(/<[^>]+>/g, '') : '사업장 정보를 등록하면 열립니다') + '</small></button>' +
      '<button class="card" type="button" id="oMeet"' + (st && Meet ? '' : ' disabled') + '><b>③ 근로자 참여</b><small>' +
      (st ? '순회점검 · 회의 · 결과 공유 QR · ' + (Meet ? Meet.count(s._eval) : 0) + '/5단계 진행' : '사업장 정보를 등록하면 열립니다') + '</small></button>' +
      '</div>' +
      '<p class="note">진행 순서 예: 순회점검(③) → 사전회의(③) → 평가표 작성(②) → 위험성 결정 회의(③) → 개선 후 이행 확인(③) → 결과 공유(③)</p>';
    $('#oBack').onclick = renderHome;
    if (st && Meet) $('#oMeet').onclick = function () {
      Meet.open(s, st, function () { RA.busy(true, '불러오는 중'); loadHome().then(function () { var n = stores.filter(function (x) { return x.code === s.code; })[0]; if (n) renderStore(n); }); });
    };
    $('#oSite').onclick = function () { renderSite(s); };
    if (st && Eval) $('#oEval').onclick = function () {
      Eval.open(s, st, function () { RA.busy(true, '불러오는 중'); loadHome(); });
    };
    window.scrollTo(0, 0);
  }

  /* ---------- 사업장 정보 등록 ---------- */
  function renderSite(s) {
    var st = s._site || {}, first = !s._site;
    var equip = st.equip || (first && s.wh > 0 ? ['warehouse', 'rack'] : []);
    var work = st.work || [];
    function chips(list, name, picked) {
      return list.map(function (x) { return '<label class="chip"><input type="checkbox" name="' + name + '" value="' + x[0] + '"' + (picked.indexOf(x[0]) >= 0 ? ' checked' : '') + '><span>' + x[1] + '</span></label>'; }).join('');
    }
    function row(k, v) { return '<div><small>' + k + '</small><b>' + esc(v == null || v === '' ? '-' : v) + '</b></div>'; }
    RA.view.innerHTML =
      '<button class="link back" type="button" id="sBack">‹ 내 매장</button>' +
      '<h1>' + esc(s.name) + '<br><em>사업장 정보</em></h1>' +
      '<section class="box"><h2>기본 정보</h2><p class="muted">매장담당현황에서 자동으로 가져온 내용입니다. 틀리면 파트장에게 알려 주세요.</p>' +
      '<div class="grid info">' + row('형태', s.type) + row('팀', s.team) + row('오픈일', s.open) + row('평수', s.py != null ? s.py + '평' : '') + row('창고', s.wh != null ? s.wh + '평' : '') + row('파트장', s.part) + '</div></section>' +
      '<section class="box"><h2>근로자 현황</h2><div class="nums">' +
      '<label>정규직<span><input id="fReg" type="number" inputmode="numeric" min="0" max="999" value="' + (st.regular != null ? st.regular : '') + '" placeholder="입력"> 명</span></label>' +
      '<label>단시간 근로자<span><input id="fPart" type="number" inputmode="numeric" min="0" max="999" value="' + (st.partTime != null ? st.partTime : '') + '" placeholder="입력"> 명</span></label>' +
      '</div><p class="muted">없으면 0을 입력하세요.</p><div>' +
      '</div></section>' +
      '<section class="box"><h2>매장 구조</h2><div class="seg">' +
      '<label><input type="radio" name="fFloor" value="single"' + (st.floors === 'single' ? ' checked' : '') + '><span>단층 매장</span></label>' +
      '<label><input type="radio" name="fFloor" value="multi"' + (st.floors === 'multi' ? ' checked' : '') + '><span>복층 매장 (내부 계단)</span></label>' +
      '</div></section>' +
      '<section class="box"><h2>보유 설비</h2><p class="muted">매장에 있는 것을 모두 눌러 주세요.' + (first && s.wh > 0 ? ' 창고 평수가 있어 창고·창고 랙을 미리 골라 두었습니다.' : '') + '</p>' +
      EQUIP.map(function (g) { return '<div class="cg"><small>' + g[0] + '</small><div class="chips">' + chips(g[1], 'fEq', equip) + '</div></div>'; }).join('') +
      '</section>' +
      '<section class="box"><h2>근무 형태</h2><div class="chips col">' + chips(WORK, 'fWk', work) + '</div></section>' +
      '<section class="box"><h2>최근 3년 재해·아차사고</h2><div class="seg">' +
      '<label><input type="radio" name="fAcc" value="0"' + (st.accident === true ? '' : ' checked') + '><span>없음</span></label>' +
      '<label><input type="radio" name="fAcc" value="1"' + (st.accident === true ? ' checked' : '') + '><span>있음</span></label>' +
      '</div><textarea id="fAccT" class="inp" maxlength="300" placeholder="있으면 간단히 (예: 25년 3월 창고 랙에서 박스 떨어짐)"' + (st.accident === true ? '' : ' hidden') + '>' + esc(st.accidentText || '') + '</textarea></section>' +
      '<section class="box"><h2>작성자</h2><input id="fBy" class="inp" maxlength="20" value="' + esc(st.by || s.mgr || '') + '" placeholder="이름"></section>' +
      '<div class="countbar" id="fCnt"></div>' +
      '<p class="help" id="fErr"></p>' +
      '<button class="btn" id="fSave" type="button">저장하기</button>';
    $('#sBack').onclick = function () { renderStore(s); };
    function picked(name) { return Array.prototype.map.call(document.querySelectorAll('input[name="' + name + '"]:checked'), function (x) { return x.value; }); }
    function count() {
      var fl = (document.querySelector('input[name="fFloor"]:checked') || {}).value;
      var add = picked('fEq').length + picked('fWk').length + (fl === 'multi' ? 1 : 0);
      $('#fCnt').innerHTML = '이 매장 위험성평가표 <b>' + (COMMON + add) + '개 항목</b><small>공통 ' + COMMON + ' + 선택 ' + add + '</small>';
    }
    Array.prototype.forEach.call(document.querySelectorAll('.box input'), function (x) { x.addEventListener('change', count); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="fAcc"]'), function (x) { x.onchange = function () { $('#fAccT').hidden = x.value !== '1' || !x.checked; }; });
    count();
    $('#fSave').onclick = function () {
      var fl = (document.querySelector('input[name="fFloor"]:checked') || {}).value;
      var reg = parseInt($('#fReg').value, 10), pt = parseInt($('#fPart').value, 10);
      var acc = (document.querySelector('input[name="fAcc"]:checked') || {}).value === '1';
      var by = $('#fBy').value.trim();
      var miss = [];
      if (!(reg >= 0 && reg < 1000)) miss.push(['fReg', '정규직 인원 (없으면 0)']);
      if (!(pt >= 0 && pt < 1000)) miss.push(['fPart', '단시간 근로자 인원 (없으면 0)']);
      if (!fl) miss.push(['', '매장 구조 (단층·복층)']);
      if (!by) miss.push(['fBy', '작성자 이름']);
      var err = $('#fErr');
      if (miss.length) {
        err.innerHTML = '<b>아래 항목을 입력해 주세요.</b><br>· ' + miss.map(function (m) { return m[1]; }).join('<br>· ');
        err.classList.add('show');
        var first = miss[0][0] ? $('#' + miss[0][0]) : document.querySelector('input[name="fFloor"]');
        if (first) { first.closest('.box').scrollIntoView({ behavior: 'smooth', block: 'center' }); if (miss[0][0]) setTimeout(function () { first.focus(); }, 400); }
        return;
      }
      err.classList.remove('show');
      var data = {
        code: s.code, regular: reg, partTime: pt, floors: fl, equip: picked('fEq'), work: picked('fWk'),
        accident: acc, accidentText: acc ? $('#fAccT').value.trim().slice(0, 300) : '', by: by.slice(0, 20),
        uid: auth.currentUser.uid, updatedAt: TS()
      };
      RA.busy(true, '저장하는 중');
      db.collection('sites').doc(s.code).set(data).then(function () {
        saved = s.name;
        return loadHome();
      }).catch(function (e) {
        RA.busy(false);
        err.innerHTML = '<b>저장하지 못했습니다.</b><br>인터넷 연결을 확인하고 다시 눌러 주세요. (' + esc(e.code || e) + ')';
        err.classList.add('show');
      });
    };
    window.scrollTo(0, 0);
  }

  return { start: start, resume: resume };
};
