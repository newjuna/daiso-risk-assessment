/* 매장 위험성평가 · R2.2 4단계 위험 정하기 · 5단계 고칠 방법 정하기 (점장 화면)
 * 4단계: 시작 안내(새로 온 분 QR) → 항목마다 "이렇게 하고 있나요?" → 함께한 사람 → 회의 사진
 *        답: 네, 다 하고 있어요 = 하 · 일부만 = 중 · 안 하고 있어요 = 상 · 없어요 = 해당 없음
 * 5단계: 상·중 항목마다 지금 모습 사진 + 고칠 방법(눌러서 고르기·직접 적기) + 담당·완료 예정일(자동)
 * 저장: evals/{매장코드}-first 의 items.{항목번호} · steps.decide · steps.fix
 */
window.RateApp = function (C) {
  'use strict';
  var W = C.W, PH = C.PH, RA = C.RA, esc = C.esc, TS = C.TS, kick = C.kick, Tour = C.Tour;
  var DUE = { '상': 14, '중': 30 };
  var KEEP_RE = /현\s*상태\s*유지|현행\s*유지|현상\s*유지|그대로\s*유지/;
  var DEL = function () { return firebase.firestore.FieldValue.delete(); };
  var ANS = [
    ['하', '네, 다 하고 있어요', '하 · 지금처럼 유지'],
    ['중', '일부만 하고 있어요', '중 · 30일 안에 고쳐요'],
    ['상', '안 하고 있어요 · 크게 다칠 수 있어요', '상 · 바로 조심하고 14일 안에 고쳐요'],
    ['na', '우리 매장엔 없어요', '이 작업·설비가 없어요']
  ];

  /* ---------- 계산 ---------- */
  function list(s) { return window.EvalApp(RA).applicable(s._site || {}, s._eval); }
  function items(s) { return (s._eval && s._eval.items) || {}; }
  function stepOf(s, k) { return (s._eval && s._eval.steps && s._eval.steps[k]) || {}; }
  function acts(s) { var m = items(s); return list(s).filter(function (it) { var x = m[it.id]; return x && (x.r === '상' || x.r === '중'); }); }
  function rated(s) { var m = items(s); return list(s).every(function (it) { return m[it.id] && m[it.id].r; }); }
  function fixed(x) { return !!(x && x.before && x.fix && !KEEP_RE.test(x.fix) && x.owner && x.due); }
  function fixOk(s) { var m = items(s); return acts(s).every(function (it) { return fixed(m[it.id]); }); }
  function no(it) { return it.when === 'custom' ? '추가' + it.id.slice(1) : ('0' + (+it.id.slice(1))).slice(-2); }
  function pad(x) { return ('0' + x).slice(-2); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }
  function md(k) { var p = String(k).split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일'; }
  function err(e) { var c = (e && e.code) || (e && e.message) || e; return c === 'permission-denied' ? '권한이 없어요. 안전보건팀에 알려 주세요.' : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. (' + c + ')'; }
  // 항목 하나 저장 (rec에 없는 칸은 지움)
  function saveItem(s, id, rec, quiet) {
    var FIELDS = ['r', 'now', 'at', 'fix', 'owner', 'due', 'before', 'after', 'r2', 'doneAt'], full = {};
    FIELDS.forEach(function (f) { full[f] = rec[f] === undefined ? (s._eval ? DEL() : null) : rec[f]; });
    if (!s._eval) FIELDS.forEach(function (f) { if (full[f] === null) delete full[f]; });
    var p = { items: {} }; p.items[id] = full;
    return C.saveDoc(s, p, quiet);
  }

  /* ======================= 4단계 · 위험 정하기 ======================= */
  function start4(s) { Tour.load(s).then(function () { intro(s); }).catch(function () { }); }
  function firstTodo(s) { var m = items(s), l = list(s); for (var i = 0; i < l.length; i++) if (!m[l[i].id] || !m[l[i].id].r) return i; return 0; }

  function intro(s, dir) {
    var l = list(s), m = items(s), done = l.filter(function (it) { return m[it.id] && m[it.id].r; }).length;
    W.show(kick('4단계 · 위험 정하기') + '<h2>근로자와 함께<br><em>위험한 정도</em>를 정해요</h2>' +
      '<p class="d">항목을 하나씩 보면서 <b>"이렇게 하고 있나요?"</b>에 답하면 돼요.<br>답에 따라 상·중·하가 정해져요.</p>' +
      '<div class="next"><small>우리 매장 평가표</small><b>' + l.length + '개 항목' + (done ? ' · ' + done + '개 정함' : '') + '</b><ul><li>모르겠으면 <strong>더 위험한 쪽</strong>을 골라 주세요</li><li>근로자에게 "여기선 어때요?" 물어봐 주세요</li></ul></div>' +
      '<div class="foot col"><button class="btn" type="button" id="rGo">' + (done ? '이어서 정하기' : '시작하기') + '</button>' +
      '<button class="btn line" type="button" id="rQr">새로 온 분이 있어요 · QR 띄우기</button>' +
      (done ? '<button class="btn line" type="button" id="rList">항목 목록 보기</button>' : '') +
      '<button class="btn ghost wide" type="button" id="wPrev">이전</button></div>',
      C.opt(s, 4, { dir: dir, back: function () { C.home(s, 'back'); } }));
    W.$('#rGo').onclick = function () { rate(s, firstTodo(s)); };
    W.$('#rQr').onclick = function () { qr(s); };
    if (W.$('#rList')) W.$('#rList').onclick = function () { rlist(s); };
  }
  function qr(s, dir) {
    RA.busy(true, 'QR 준비 중');
    Tour.meet(s, 'decide').then(function (mid) {
      RA.busy(false);
      W.show(kick('4단계 · 위험 정하기') + '<h2 class="sm">새로 온 분만<br>QR을 찍게 해 주세요</h2>' +
        '<div class="qrbig">' + Tour.qrSvg(Tour.joinUrl(mid)) + '</div>' +
        '<p class="live"><b id="qN">0</b>명 참여했어요</p><div class="names" id="qNm"></div>' +
        '<p class="hint">이미 등록한 분은 찍지 않아도 돼요. 끝에서 <b>함께한 분</b>을 눌러 주면 돼요.</p>' +
        W.foot({ prev: '이전', next: '시작하기' }),
        C.opt(s, 4, { dir: dir, back: function () { intro(s, 'back'); } }));
      Tour.live(s, mid, 'decide', function (here) { var n = W.$('#qN'); if (!n) return; n.textContent = here.length; W.$('#qNm').innerHTML = Tour.names(here); });
      W.$('#wNext').onclick = function () { rate(s, firstTodo(s)); };
    }).catch(function (e) { RA.busy(false); RA.toast('QR을 만들지 못했어요. ' + err(e)); });
  }

  function rate(s, i, dir) {
    var l = list(s), it = l[i], x = items(s)[it.id] || {};
    var okHtml = it.ok
      ? '<div class="next okb" id="okb"><small>이렇게 하고 있나요?</small><b>' + esc(it.ok) + '</b></div>'
      : '<div class="next okb" id="okb"><small>매장에서 찾은 위험</small><b>지금 이 위험을 잘 막고 있나요?</b></div>';
    W.show(kick('4단계 · 위험 정하기 · ' + (i + 1) + ' / ' + l.length) +
      '<p class="iplace">' + esc(it.place) + (it.type ? ' · ' + esc(it.type) : '') + '</p><h2 class="sm">' + esc(it.hazard) + '</h2>' + okHtml +
      '<div class="choice one" id="rch">' + ANS.map(function (a) { return '<button type="button" data-v="' + a[0] + '"' + (x.r === a[0] ? ' class="sel"' : '') + '>' + a[1] + '<small>' + a[2] + '</small></button>'; }).join('') + '</div>' +
      '<div class="rlinks"><button class="again" type="button" id="cAgain">▶ 따라 해 보기</button><button class="again" type="button" id="rList">항목 목록</button></div>' +
      W.foot({ prev: '이전', next: x.r ? '다음' : '' }),
      C.opt(s, 4, { dir: dir, back: function () { if (i) rate(s, i - 1, 'back'); else intro(s, 'back'); }, after: function () { if (W.once('rate')) coach(); } }));
    W.$('#cAgain').onclick = coach;
    W.$('#rList').onclick = function () { rlist(s); };
    if (W.$('#wNext')) W.$('#wNext').onclick = function () { next(s, i); };
    W.$$('#rch button').forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute('data-v');
        W.$$('#rch button').forEach(function (y) { y.classList.toggle('sel', y === b); });
        answer(s, it, v).then(function () { setTimeout(function () { next(s, i); }, 250); }).catch(function (e) { RA.toast(err(e)); });
      };
    });
  }
  function answer(s, it, v) {
    var old = items(s)[it.id] || {}, rec = { r: v, at: firebase.firestore.Timestamp.now() };
    if (v === '하') rec.now = it.ok || '현재 조치로 관리하고 있음';
    else if (v === '중') rec.now = it.ok ? it.ok + ' (일부만 하고 있음)' : '일부만 막고 있음';
    else if (v === '상') rec.now = '없음';
    if (v === '상' || v === '중') {
      // 이미 정해 둔 고칠 방법은 그대로 두고, 기한만 등급에 맞춤
      ['fix', 'owner', 'before', 'after', 'r2', 'doneAt'].forEach(function (k) { if (old[k]) rec[k] = old[k]; });
      rec.due = old.due && old.r === v ? old.due : addDays(DUE[v]);
    } else if (old.before || old.after) PH.trash(s.code, [old.before, old.after]);
    if (old.r === v && v !== '상' && v !== '중') return Promise.resolve();
    return saveItem(s, it.id, rec, true);
  }
  function next(s, i) { if (i + 1 < list(s).length) rate(s, i + 1); else if (rated(s)) attend4(s); else rlist(s); }
  function coach() {
    var okb = W.$('#okb'); if (!okb) return;
    W.spot(okb, '<small>따라 해 보기 · 1 / 2</small>먼저 이 회색 칸을 읽어 주세요.<br>매장에서 <b>이렇게 하고 있는지</b> 근로자와 같이 봐요.', [['다음', step2]]);
    function step2() {
      var b = W.$('#rch'); if (!b) return;
      W.spot(b, '<small>따라 해 보기 · 2 / 2</small>답에 맞는 버튼 <b>하나만</b> 누르면 다음 항목으로 넘어가요.<br><b>모르겠으면 더 위험한 쪽</b>을 골라 주세요.', [['알겠어요', W.closeCoach]]);
    }
  }
  // 항목 목록 (정한 것 · 안 정한 것 한눈에 · 눌러서 바로 가기)
  function rlist(s, dir) {
    var l = list(s), m = items(s), left = l.filter(function (it) { return !m[it.id] || !m[it.id].r; }).length;
    function lv(x) {
      if (!x || !x.r) return '<span class="tag r">아직</span>';
      if (x.r === 'na') return '<span class="tag">없음</span>';
      return '<span class="lv ' + (x.r === '상' ? 'h' : x.r === '중' ? 'm' : 'l') + '">' + x.r + '</span>';
    }
    W.show(kick('4단계 · 위험 정하기') + '<h2 class="sm">항목 목록</h2><p class="d">' + (left ? '아직 정하지 않은 항목이 <b>' + left + '개</b> 있어요.' : '모든 항목을 정했어요. 바꿀 항목을 눌러 주세요.') + '</p>' +
      '<div class="ilist">' + l.map(function (it, i) {
        return '<button type="button" data-i="' + i + '"><em>' + (i + 1) + '</em><span><small>' + esc(it.place) + '</small>' + esc(it.hazard) + '</span>' + lv(m[it.id]) + '</button>';
      }).join('') + '</div>' +
      W.foot({ prev: '이전', next: left ? '안 정한 것부터' : '다 정했어요' }),
      C.opt(s, 4, { dir: dir, back: function () { intro(s, 'back'); } }));
    W.$$('.ilist button').forEach(function (b) { b.onclick = function () { rate(s, +b.getAttribute('data-i')); }; });
    W.$('#wNext').onclick = function () { if (left) rate(s, firstTodo(s)); else attend4(s); };
  }
  function attend4(s, dir) {
    Tour.attendStep(s, 'decide', { n: 4, kick: '4단계 · 위험 정하기', title: '위험을 같이 정한 분을<br>눌러 주세요', dir: dir, back: function () { rlist(s, 'back'); }, next: function () { photo4(s); } });
  }
  function photo4(s, dir) {
    var st = stepOf(s, 'decide'), pb;
    W.show(kick('4단계 · 위험 정하기') + '<h2>함께 정하는 모습을<br><em>사진</em>으로 남겨요</h2>' +
      '<div class="psec"><b>위험성 결정 회의 사진</b><small>지금 못 찍으면 나중에 올려도 돼요.<br>최종 제출 전에는 꼭 있어야 해요.</small><div id="pBox"></div></div>' +
      W.foot({ prev: '이전', next: '위험 정하기 끝' }),
      C.opt(s, 4, { dir: dir, back: function () { attend4(s, 'back'); } }));
    pb = PH.box(W.$('#pBox'), { code: s.code, step: 'decide', ids: st.photos || [], onChange: function (ids) { return C.saveStep(s, 'decide', { photos: ids }, true); } });
    W.$('#wNext').onclick = function () {
      if (pb.busy()) { RA.toast('사진을 올리는 중이에요. 잠시만 기다려 주세요.'); return; }
      Tour.closeMeet(s, 'decide');
      C.saveStep(s, 'decide', { done: true, doneAt: TS() }).then(function () { done4(s); }).catch(function () { });
    };
  }
  function done4(s) {
    var m = items(s), l = list(s), c = { '하': 0, '중': 0, '상': 0, na: 0 };
    l.forEach(function (it) { var x = m[it.id]; if (x && c[x.r] !== undefined) c[x.r]++; });
    var a = c['상'] + c['중'];
    W.cele(C.opt(s, 5, {
      title: '위험을 다 정했어요!',
      msg: l.length + '개 항목 중<br><b>지금처럼 유지 ' + c['하'] + ' · 고칠 것 ' + a + '</b>' + (a ? ' (상 ' + c['상'] + ' · 중 ' + c['중'] + ')' : '') + (c.na ? '<br>없는 항목 ' + c.na + '개' : ''),
      kick: '다음 · 5단계', next: a ? '고칠 방법 정하기' : '고칠 것이 없어요',
      list: a ? ['고칠 것 ' + a + '개만 봐요', '지금 모습 사진을 찍고', '어떻게 고칠지 눌러서 고르면 돼요'] : ['5단계는 바로 끝나요'],
      btn: '고칠 방법 정하기', go: function () { start5(s); },
      btn2: '나중에 할게요', go2: function () { C.home(s); }, back: function () { C.home(s, 'back'); }
    }));
  }

  /* ======================= 5단계 · 고칠 방법 정하기 ======================= */
  function start5(s) {
    var a = acts(s);
    if (!a.length) { C.saveStep(s, 'fix', { done: true, doneAt: TS() }).then(function () { done5(s); }).catch(function () { }); return; }
    var m = items(s), k = 0;
    for (var i = 0; i < a.length; i++) if (!fixed(m[a[i].id])) { k = i; break; }
    fix(s, k);
  }
  function fix(s, i, dir) {
    var a = acts(s), it = a[i], x = items(s)[it.id] || {}, sugg = String(it.fix || '').split(/,\s*/).filter(Boolean);
    var cur = { fix: x.fix || '', owner: x.owner || String(s.mgr || '').slice(0, 20), due: x.due || addDays(DUE[x.r]), before: x.before || '' };
    var parts = cur.fix ? cur.fix.split(/,\s*/) : [];
    var ownText = parts.filter(function (p) { return sugg.indexOf(p) < 0; }).join(', '), typed = !!ownText;
    W.show(kick('5단계 · 고칠 방법 · ' + (i + 1) + ' / ' + a.length) +
      '<p class="iplace">' + esc(it.place) + '</p><h2 class="sm">' + esc(it.hazard) + '</h2>' +
      '<span class="badge ' + (x.r === '상' ? 'h' : '') + '">' + x.r + ' · ' + md(cur.due) + '까지 고쳐요</span>' +
      '<div class="psec"><b>지금 모습 사진</b><small>고치기 전 모습이에요. 꼭 한 장 찍어 주세요.</small><div id="bBox"></div></div>' +
      '<div class="psec"><b>어떻게 고칠까요?</b><small>눌러서 고르세요. 여러 개 골라도 돼요.</small>' +
      '<div class="choice many" id="fch">' + sugg.map(function (g, k) { return '<button type="button" data-k="' + k + '"' + (parts.indexOf(g) >= 0 ? ' class="sel"' : '') + '>' + esc(g) + '</button>'; }).join('') +
      '<button type="button" id="fOwn"' + (typed ? ' class="sel"' : '') + '>✎ 직접 적을게요</button></div>' +
      '<textarea class="fld left ta" id="fTxt" maxlength="300" placeholder="예: 후문 경사로에 미끄럼방지 테이프 붙이기"' + (typed || !sugg.length ? '' : ' hidden') + '>' + esc(ownText) + '</textarea>' +
      '<p class="perr" id="fErr"></p></div>' +
      '<div class="who2"><span>담당 <b id="oV">' + esc(cur.owner) + '</b> · 완료 예정 <b id="dV">' + md(cur.due) + '</b></span><button type="button" class="link" id="wChg">바꾸기</button></div>' +
      '<div class="chgbox" id="chg" hidden><label>담당<input class="fld left" id="oIn" maxlength="20" value="' + esc(cur.owner) + '"></label>' +
      '<label>완료 예정일<input class="fld left" id="dIn" type="date" min="' + addDays(0) + '" value="' + cur.due + '"></label></div>' +
      '<p class="fneed" id="fNeed"></p>' +
      W.foot({ prev: '이전', next: '다음' }),
      C.opt(s, 5, { dir: dir, back: function () { if (i) fix(s, i - 1, 'back'); else C.home(s, 'back'); } }));
    if (!sugg.length) W.$('#fOwn').classList.add('sel');
    var pb = PH.box(W.$('#bBox'), {
      code: s.code, ids: cur.before ? [cur.before] : [], max: 1, wide: true, label: '📷 지금 모습 사진 찍기',
      upload: function (data) { return PH.upItem(s.code, it.id, 'before', no(it), it.place, data); },
      onChange: function (ids) { var old = cur.before; cur.before = ids[0] || ''; return store(true).then(function () { if (old && old !== cur.before) PH.trash(s.code, [old]); check(); }); }
    });
    function text() {
      var picked = W.$$('#fch [data-k]').filter(function (b) { return b.classList.contains('sel'); }).map(function (b) { return sugg[+b.getAttribute('data-k')]; });
      var own = W.$('#fOwn').classList.contains('sel') ? W.$('#fTxt').value.trim() : '';
      return picked.concat(own ? [own] : []).join(', ');
    }
    // 빠진 것 목록 (다음 버튼은 늘 눌리고, 빠진 게 있으면 무엇이 빠졌는지 알려 줌)
    function need() {
      var t = text(), m = [];
      if (!cur.before) m.push(['bBox', '지금 모습 사진을 찍어 주세요']);
      if (!t) m.push(['fch', '어떻게 고칠지 하나 이상 눌러 주세요']);
      else if (KEEP_RE.test(t)) m.push(['fch', '"지금처럼 유지"는 고칠 방법이 아니에요']);
      if (!cur.owner) m.push(['oIn', '담당을 적어 주세요']);
      return m;
    }
    function check() {
      var t = text(), e = W.$('#fErr'); if (!e) return;
      e.textContent = KEEP_RE.test(t) ? '"지금처럼 유지"는 고칠 방법이 아니에요. 실제로 바꿀 것을 적어 주세요.' : '';
      var n = W.$('#fNeed'); if (n && n.textContent && !need().length) n.textContent = '';
      W.$('#wNext').disabled = false;
    }
    function store(quiet) {
      var rec = { r: x.r, now: x.now || '', at: x.at || firebase.firestore.Timestamp.now(), fix: text().slice(0, 300) || x.fix || '', owner: cur.owner, due: cur.due, before: cur.before };
      ['after', 'r2', 'doneAt'].forEach(function (k) { if (x[k]) rec[k] = x[k]; });
      return saveItem(s, it.id, rec, quiet).then(function () { x = items(s)[it.id] || x; });
    }
    W.$$('#fch [data-k]').forEach(function (b) { b.onclick = function () { b.classList.toggle('sel'); check(); }; });
    W.$('#fOwn').onclick = function () { var on = !W.$('#fOwn').classList.contains('sel'); W.$('#fOwn').classList.toggle('sel', on); W.$('#fTxt').hidden = !on; if (on) W.$('#fTxt').focus(); check(); };
    W.$('#fTxt').oninput = check;
    W.$('#wChg').onclick = function () { W.$('#chg').hidden = !W.$('#chg').hidden; };
    W.$('#oIn').oninput = function () { cur.owner = W.$('#oIn').value.trim().slice(0, 20); W.$('#oV').textContent = cur.owner || '-'; check(); };
    W.$('#dIn').onchange = function () { if (W.$('#dIn').value) { cur.due = W.$('#dIn').value; W.$('#dV').textContent = md(cur.due); } check(); };
    check();
    W.$('#wNext').onclick = function () {
      if (pb.busy()) { RA.toast('사진을 올리는 중이에요. 잠시만 기다려 주세요.'); return; }
      var m = need();
      if (m.length) {
        W.$('#fNeed').innerHTML = m.map(function (x) { return '· ' + x[1]; }).join('<br>');
        if (m[0][0] === 'oIn') W.$('#chg').hidden = false;
        var el = W.$('#' + m[0][0]); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('blink'); void el.offsetWidth; el.classList.add('blink'); }
        return;
      }
      RA.busy(true, '저장하는 중');
      store(true).then(function () { RA.busy(false); if (i + 1 < a.length) fix(s, i + 1); else finish5(s); }, function (e) { RA.busy(false); RA.toast(err(e)); });
    };
  }
  function finish5(s) { C.saveStep(s, 'fix', { done: true, doneAt: TS() }).then(function () { done5(s); }).catch(function () { }); }
  function done5(s) {
    var a = acts(s), m = items(s), h = a.filter(function (it) { return m[it.id].r === '상'; });
    W.cele(C.opt(s, 6, {
      title: a.length ? '고칠 방법을 정했어요!' : '고칠 것이 없어요!',
      msg: a.length ? '고칠 것 <b>' + a.length + '개</b>의 방법과 날짜를 정했어요.' + (h.length ? '<br><b>상 ' + h.length + '개</b>는 고칠 때까지 근로자에게 조심하라고 알려 주세요.' : '') : '모든 항목이 지금처럼 유지돼요.',
      kick: '다음 · 6단계 (다음 업데이트에서 열려요)', next: '결과 알리기',
      list: ['근로자를 다시 모아 주세요', 'QR을 찍으면 결과가 휴대폰에 나와요', '근로자가 "확인했어요"를 누르면 끝'],
      btn: '매장 홈으로', go: function () { C.home(s); }, back: function () { C.home(s, 'back'); }
    }));
  }

  return { start4: start4, start5: start5, rated: rated, fixOk: fixOk, acts: acts };
};
