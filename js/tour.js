/* 매장 위험성평가 · R2.1 2단계 현장 둘러보기 · 3단계 의견 모으기 (점장 화면)
 * 2단계: 근로자 모으기 → QR 참여 등록 → 구역별 확인(위험 발견 시 메모·사진) → 함께 둘러본 사진
 * 3단계: 사전회의 QR(의견) → 찾은 위험·의견 하나씩 정하기 → 함께한 사람 확인 → 회의 사진
 * 저장: evals/{매장코드}-first 의 steps.patrol · steps.pre · custom(매장에서 추가한 위험)
 *       evals/…/people(참여 근로자) · evals/…/opinions(근로자 의견) · meets(QR)
 */
window.TourApp = function (C) {
  'use strict';
  var W = C.W, PH = C.PH, RA = C.RA, db = C.db, esc = C.esc, TS = C.TS, kick = C.kick;
  var HOURS = 3;
  var STEP_TITLE = { patrol: '현장 둘러보기', pre: '사전회의 (의견 모으기)', decide: '위험성 결정 회의', check: '감소대책 이행 확인', share: '결과 공유' };
  // 둘러볼 구역 · 마지막 칸: 이 설비·작업이 있는 매장만 (없으면 모든 매장)
  var AREAS = [
    ['entry', '출입구 · 매장 바닥', '비 오는 날 미끄럽지 않은지, 통로에 박스가 쌓여 있지 않은지', null],
    ['shelf', '진열대 · 진열 집기', '높은 칸에 무거운 상품이 없는지, 튀어나온 훅이 없는지', null],
    ['pos', '계산대', '오래 서 있는 자리에 매트가 있는지, 바닥에 걸릴 것이 없는지', null],
    ['exit', '비상구 · 소화기 · 전기', '비상구 앞에 물건이 없는지, 소화기가 제자리에 있는지, 멀티탭이 문어발이 아닌지', null],
    ['wh', '창고 · 창고 랙', '랙이 벽·바닥에 고정돼 있는지, 위 칸에 무거운 박스가 없는지', ['warehouse', 'rack']],
    ['stairs', '계단', '계단이 미끄럽지 않은지, 손잡이를 잡을 수 있는지', ['multi']],
    ['lift', '리프트 · 엘리베이터 · 에스컬레이터', '문이 열리면 멈추는지, 사람 탑승 금지 표지가 있는지', ['lift', 'elev', 'escal']],
    ['dock', '하역장 · 입고 장소', '후진하는 차를 봐 줄 사람이 있는지, 끝 쪽에 노란 표시가 있는지', ['dock']],
    ['tool', 'L카 · 대차 · 사다리 · 압착기', '바퀴·발판이 고장 나지 않았는지, 정해진 사람만 쓰는지', ['lcar', 'roll', 'handcar', 'ladder', 'press', 'forklift', 'aerial']]
  ];
  var T = null; // 지금 진행 중인 매장의 사람·의견

  function evRef(s) { return db.collection('evals').doc(s.code + '-first'); }
  function stepOf(s, k) { return (s._eval && s._eval.steps && s._eval.steps[k]) || {}; }
  function keys(site) { return ((site && site.equip) || []).concat((site && site.work) || []).concat(site && site.floors === 'multi' ? ['multi'] : []); }
  function areas(s) {
    var k = keys(s._site);
    return AREAS.filter(function (a) { return !a[3] || a[3].some(function (x) { return k.indexOf(x) >= 0; }); });
  }
  function workers(s) { var t = s._site || {}; return (t.regular || 0) + (t.partTime || 0); }
  function rid() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(36)).slice(-2); }).join(''); }
  function err(e) { var c = (e && e.code) || e; return c === 'permission-denied' ? '권한이 없어요. 안전보건팀에 알려 주세요.' : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. (' + c + ')'; }

  /* ---------- 사람 · 의견 불러오기 ---------- */
  function load(s) {
    RA.busy(true, '불러오는 중');
    T = { code: s.code, people: [], ops: [] };
    return Promise.all([
      evRef(s).collection('people').get().then(function (q) { T.people = q.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }).sort(byName); }),
      evRef(s).collection('opinions').get().then(function (q) { T.ops = q.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }).sort(byAt); })
    ]).then(function () { RA.busy(false); }, function (e) { RA.busy(false); RA.toast(err(e)); throw e; });
  }
  function byName(a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); }
  function byAt(a, b) { return ((a.at && a.at.seconds) || 0) - ((b.at && b.at.seconds) || 0); }

  /* ---------- QR (회의) ---------- */
  // 이 단계의 열린 QR이 10분 이상 남았으면 다시 쓰고, 아니면 새로 만듦
  function meet(s, step) {
    var st = stepOf(s, step);
    var reuse = st.mid ? db.collection('meets').doc(st.mid).get().then(function (d) {
      var m = d.exists ? d.data() : null;
      return m && m.open && m.expires && m.expires.toMillis() > Date.now() + 10 * 60000 ? st.mid : '';
    }).catch(function () { return ''; }) : Promise.resolve('');
    return reuse.then(function (mid) {
      if (mid) return mid;
      mid = rid();
      return db.collection('meets').doc(mid).set({
        code: s.code, eid: s.code + '-first', storeName: s.name, step: step, stepName: STEP_TITLE[step],
        open: true, expires: firebase.firestore.Timestamp.fromMillis(Date.now() + HOURS * 3600000), by: String(s.mgr || '점장').slice(0, 20), at: TS()
      }).then(function () { var p = { mid: mid }; if (!st.at) p.at = TS(); return C.saveStep(s, step, p, true); }).then(function () { return mid; });
    });
  }
  function closeMeet(s, step) {
    var mid = stepOf(s, step).mid;
    if (!mid) return;
    try { db.collection('meets').doc(mid).update({ open: false }).catch(function () { }); } catch (e) { }
  }
  function qrSvg(text) {
    if (!window.qrcode) return '<p class="perr">QR 프로그램을 불러오지 못했어요. 새로 고침해 주세요.</p>';
    var q = window.qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  }
  function joinUrl(mid) { return location.origin + location.pathname + '?j=' + mid; }
  // 실시간으로 참여 인원·의견 수 보여 주기 (화면을 떠나면 자동으로 끔)
  function live(s, mid, step, onPeople, onOps) {
    var u1 = evRef(s).collection('people').onSnapshot(function (q) {
      T.people = q.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }).sort(byName);
      onPeople(T.people.filter(function (p) { return p.mid === mid || (p.att && p.att[step]); }));
    }, function () { });
    var u2 = evRef(s).collection('opinions').onSnapshot(function (q) {
      T.ops = q.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }).sort(byAt);
      if (onOps) onOps(T.ops.filter(function (o) { return o.mid === mid; }));
    }, function () { });
    W.onLeave(function () { u1(); u2(); });
  }
  function names(list) { return list.map(function (p) { return '<span>' + esc(p.name) + '</span>'; }).join(''); }

  /* ======================= 2단계 · 현장 둘러보기 ======================= */
  function start2(s) { load(s).then(function () { gather(s); }).catch(function () { }); }

  function gather(s, dir) {
    var t = s._site || {}, plan = C.planOf(s), later = plan.notice !== 'done';
    W.show(kick('2단계 · 현장 둘러보기') + '<h2>근무 중인 근로자를<br><em>모아</em> 주세요</h2>' +
      '<p class="d">위험성평가는 <b>근로자와 함께</b> 해야 해요.<br>잠깐만 모여 달라고 해 주세요.</p>' +
      '<div class="next"><small>우리 매장</small><b>근로자 ' + workers(s) + '명</b><ul><li>정규직 ' + (t.regular || 0) + '명 · 단시간 ' + (t.partTime || 0) + '명</li><li>못 오신 분은 결과를 알릴 때 따로 챙겨요</li></ul></div>' +
      (later ? '<div class="script">"이번에 우리 매장 위험성평가를 해요. 같이 매장을 돌면서 위험한 곳을 찾고, 의견을 듣고, 고칠 방법을 정할 거예요. 휴대폰으로 QR을 찍어 참여해 주세요."</div>' +
        '<div class="choice many"><button type="button" id="gNotice">모인 김에 안내했어요<small>계획 단계의 "근로자 안내"가 끝난 것으로 바뀌어요</small></button></div>' : '') +
      W.foot({ prev: '이전', next: '모였어요' }),
      C.opt(s, 2, { dir: dir, back: function () { C.home(s, 'back'); } }));
    if (later) W.$('#gNotice').onclick = function () { W.$('#gNotice').classList.toggle('sel'); };
    W.$('#wNext').onclick = function () {
      var b = W.$('#gNotice');
      var p = b && b.classList.contains('sel') ? C.saveStep(s, 'plan', { notice: 'done', noticeAt: TS() }) : Promise.resolve();
      p.then(function () { qr(s); }).catch(function () { });
    };
  }

  function qr(s, dir) {
    RA.busy(true, 'QR 준비 중');
    meet(s, 'patrol').then(function (mid) {
      RA.busy(false);
      W.show(kick('2단계 · 현장 둘러보기') + '<h2 class="sm">이 화면을 보여 주고<br>휴대폰 카메라로 찍게 해 주세요</h2>' +
        '<div class="qrbig" id="qBox">' + qrSvg(joinUrl(mid)) + '</div>' +
        '<p class="live"><b id="qN">0</b>명 참여했어요</p><div class="names" id="qNm"></div>' +
        '<p class="hint">근로자는 <b>이름만</b> 적으면 돼요 · 처음 한 번만</p>' +
        W.foot({ prev: '이전', next: '다 찍었어요', dis: true }),
        C.opt(s, 2, { dir: dir, back: function () { gather(s, 'back'); }, after: function () { if (W.once('qr')) coachQr(); } }));
      live(s, mid, 'patrol', function (here) {
        var n = W.$('#qN'); if (!n) return;
        n.textContent = here.length; W.$('#qNm').innerHTML = names(here); W.$('#wNext').disabled = !here.length;
      });
      W.$('#wNext').onclick = function () { area(s, firstOpen(s)); };
    }).catch(function (e) { RA.busy(false); RA.toast('QR을 만들지 못했어요. ' + err(e)); });
  }
  function coachQr() {
    var b = W.$('#qBox'); if (!b) return;
    W.spot(b, '<small>따라 해 보기</small>근로자가 휴대폰 <b>카메라</b>로 이 네모를 찍으면 이름을 적는 화면이 열려요.<br>찍은 사람 이름이 <b>아래에 바로</b> 나와요.', [['알겠어요', W.closeCoach]]);
  }

  function firstOpen(s) {
    var a = areas(s), got = stepOf(s, 'patrol').areas || {};
    for (var i = 0; i < a.length; i++) if (!got[a[i][0]]) return i;
    return 0;
  }
  function area(s, i, dir) {
    var a = areas(s), x = a[i], got = (stepOf(s, 'patrol').areas || {})[x[0]] || {};
    W.show(kick('2단계 · 현장 둘러보기 · ' + (i + 1) + ' / ' + a.length) + '<h2><em>' + x[1] + '</em>로<br>가 볼까요?</h2>' +
      '<p class="d">' + x[2] + ' 근로자와 같이 봐 주세요.</p>' +
      '<div class="choice one"><button type="button" data-v="ok">👀 확인했어요<small>위험한 것이 없어요</small></button>' +
      '<button type="button" data-v="none">우리 매장엔 없어요</button>' +
      '<button type="button" data-v="risk">⚠️ 위험한 걸 찾았어요<small>한 줄 메모 · 사진 한 장</small></button></div>' +
      W.foot({ prev: '이전' }),
      C.opt(s, 2, { dir: dir, back: function () { if (i) area(s, i - 1, 'back'); else qr(s, 'back'); } }));
    W.$$('.choice.one button').forEach(function (b) {
      if (b.getAttribute('data-v') === got.r) b.classList.add('sel');
      b.onclick = function () {
        var v = b.getAttribute('data-v');
        if (v === 'risk') { found(s, i); return; }
        var p = { areas: {} }; p.areas[x[0]] = { r: v, memo: '', photos: [] };
        C.saveStep(s, 'patrol', p, true).then(function () { nextArea(s, i); }).catch(function () { });
      };
    });
  }
  function nextArea(s, i) { if (i + 1 < areas(s).length) area(s, i + 1); else photo2(s); }
  function found(s, i, dir) {
    var x = areas(s)[i], got = (stepOf(s, 'patrol').areas || {})[x[0]] || {}, photos = (got.photos || []).slice(), pb;
    W.show(kick('2단계 · ' + x[1]) + '<h2>무엇이<br>위험한가요?</h2><p class="d">한 줄이면 돼요. 사진도 한 장 찍어 주세요.</p>' +
      '<textarea class="fld left ta" id="fMemo" maxlength="120" placeholder="예: 랙 위 칸에 무거운 박스가 있어요">' + esc(got.r === 'risk' ? got.memo || '' : '') + '</textarea>' +
      '<div class="psec"><b>찾은 위험 사진</b><small>지금 모습을 찍어 주세요.</small><div id="fBox"></div></div>' +
      W.foot({ prev: '이전', next: '다음', dis: !(got.r === 'risk' && got.memo) }),
      C.opt(s, 2, { dir: dir, back: function () { area(s, i, 'back'); } }));
    var m = W.$('#fMemo');
    m.oninput = function () { W.$('#wNext').disabled = !m.value.trim(); };
    if (!got.memo) setTimeout(function () { m.focus(); }, 500);
    function save(ids) { var p = { areas: {} }; p.areas[x[0]] = { r: 'risk', memo: m.value.trim().slice(0, 120), photos: ids }; return C.saveStep(s, 'patrol', p, true); }
    pb = PH.box(W.$('#fBox'), { code: s.code, step: 'found', ids: photos, max: 2, onChange: function (ids) { photos = ids; return save(ids); } });
    W.$('#wNext').onclick = function () {
      if (pb.busy()) { RA.toast('사진을 올리는 중이에요. 잠시만 기다려 주세요.'); return; }
      if (!m.value.trim()) return;
      save(photos).then(function () { nextArea(s, i); }).catch(function () { });
    };
  }
  function photo2(s, dir) {
    var st = stepOf(s, 'patrol'), pb;
    W.show(kick('2단계 · 현장 둘러보기') + '<h2>함께 둘러본 모습을<br><em>사진</em>으로 남겨요</h2>' +
      '<p class="d">근로자와 같이 있는 모습이면 돼요.<br>얼굴이 꼭 나오지 않아도 괜찮아요.</p>' +
      '<div class="psec"><b>함께 둘러본 사진</b><small>지금 못 찍으면 나중에 올려도 돼요.<br>최종 제출 전에는 꼭 있어야 해요.</small><div id="pBox"></div></div>' +
      W.foot({ prev: '이전', next: '둘러보기 끝' }),
      C.opt(s, 2, { dir: dir, back: function () { area(s, areas(s).length - 1, 'back'); } }));
    pb = PH.box(W.$('#pBox'), { code: s.code, step: 'patrol', ids: st.photos || [], onChange: function (ids) { return C.saveStep(s, 'patrol', { photos: ids }, true); } });
    W.$('#wNext').onclick = function () {
      if (pb.busy()) { RA.toast('사진을 올리는 중이에요. 잠시만 기다려 주세요.'); return; }
      C.saveStep(s, 'patrol', { done: true, doneAt: TS() }).then(function () { tourDone(s); }).catch(function () { });
    };
  }
  function tourDone(s) {
    var got = stepOf(s, 'patrol').areas || {}, a = areas(s);
    var seen = a.filter(function (x) { return got[x[0]] && got[x[0]].r !== 'none'; }).length;
    var risk = a.filter(function (x) { return got[x[0]] && got[x[0]].r === 'risk'; }).length;
    var n = T.people.filter(function (p) { return p.att && p.att.patrol; }).length;
    W.cele(C.opt(s, 3, {
      title: '현장을 둘러봤어요!',
      msg: '근로자 <b>' + n + '명</b>과 함께 <b>' + seen + '곳</b>을 봤어요.' + (risk ? '<br>위험한 곳 <b>' + risk + '곳</b>을 찾았어요.' : '') + '<br>이제 <b>근로자들의 이야기</b>를 들어 볼까요?',
      kick: '다음 · 3단계', next: '의견 모으기', list: ['모인 김에 이야기를 나눠요', '근로자가 휴대폰으로 의견을 남겨요', '평가표에 넣을지 하나씩 정하면 돼요'],
      btn: '의견 모으기', go: function () { pre(s); },
      btn2: '매장 홈으로', go2: function () { C.home(s); }, back: function () { C.home(s, 'back'); }
    }));
  }

  /* ======================= 3단계 · 의견 모으기 ======================= */
  function start3(s) { load(s).then(function () { pre(s); }).catch(function () { }); }

  function pre(s, dir) {
    RA.busy(true, 'QR 준비 중');
    meet(s, 'pre').then(function (mid) {
      RA.busy(false);
      W.show(kick('3단계 · 의견 모으기') + '<h2 class="sm">근로자들의 <em>이야기</em>를<br>들어 주세요</h2>' +
        '<p class="d">둘러본 것을 같이 이야기하고,<br>QR을 찍어 <b>의견</b>을 남기게 해 주세요.</p>' +
        '<div class="qrbig sm">' + qrSvg(joinUrl(mid)) + '</div>' +
        '<p class="live">의견 <b id="oN">0</b>개 · 참여 <b id="pN">0</b>명</p><div class="names" id="pNm"></div>' +
        '<p class="hint">이미 등록한 분은 QR을 찍고 <b>의견 남기기</b>만 누르면 돼요</p>' +
        W.foot({ prev: '이전', next: '의견 다 모았어요' }),
        C.opt(s, 3, { dir: dir, back: function () { C.home(s, 'back'); } }));
      live(s, mid, 'pre', function (here) {
        var n = W.$('#pN'); if (!n) return; n.textContent = here.length; W.$('#pNm').innerHTML = names(here);
      }, function () { var o = W.$('#oN'); if (o) o.textContent = T.ops.length; });
      W.$('#wNext').onclick = function () { review(s); };
    }).catch(function (e) { RA.busy(false); RA.toast('QR을 만들지 못했어요. ' + err(e)); });
  }

  // 정할 것: 둘러보기에서 찾은 위험 + 근로자 의견 (아직 안 정한 것만)
  function todo(s) {
    var got = stepOf(s, 'patrol').areas || {}, list = [];
    AREAS.forEach(function (a) { var g = got[a[0]]; if (g && g.r === 'risk' && !g.dec) list.push({ t: 'area', k: a[0], label: a[1], text: g.memo }); });
    T.ops.forEach(function (o) { if (!o.status) list.push({ t: 'op', o: o }); });
    return list;
  }
  function review(s, dir) {
    var list = todo(s);
    if (!list.length) { attend(s, dir); return; }
    var x = list[0], total = list.length;
    var body = x.t === 'area'
      ? '<h2>둘러보기에서<br>찾은 위험</h2><div class="next" style="margin-top:4px"><small>' + esc(x.label) + '</small><b class="quote">"' + esc(x.text) + '"</b></div>' +
        '<div class="choice one"><button type="button" data-v="add">평가표에 넣을게요<small>"매장에서 찾은 위험"으로 들어가요</small></button><button type="button" data-v="have">이미 평가표에 있어요</button></div>'
      : '<h2>' + esc(x.o.name) + '님의 의견</h2><div class="next" style="margin-top:4px"><small>' + esc(x.o.task || '의견') + '</small><b class="quote">"' + esc(x.o.text) + '"</b></div>' +
        '<div class="choice one"><button type="button" data-v="add">평가표에 넣을게요<small>"매장에서 찾은 위험"으로 들어가요</small></button><button type="button" data-v="have">이미 평가표에 있어요</button><button type="button" data-v="no">반영하지 않을게요</button></div>';
    W.show(kick('3단계 · 의견 모으기 · 남은 것 ' + total + '개') + body + W.foot({ prev: '이전' }),
      C.opt(s, 3, { dir: dir, back: function () { pre(s, 'back'); } }));
    W.$$('.choice.one button').forEach(function (b) {
      b.onclick = function () { decide(s, x, b.getAttribute('data-v')).then(function () { review(s); }).catch(function (e) { RA.toast(err(e)); }); };
    });
  }
  function addCustom(s, place, hazard) {
    var custom = ((s._eval && s._eval.custom) || []).slice();
    if (custom.length >= 30) return Promise.reject(new Error('매장에서 찾은 위험은 30개까지예요.'));
    var n = 1; custom.forEach(function (c) { n = Math.max(n, +String(c.id).slice(1) + 1); });
    var id = 'c' + n;
    custom.push({ id: id, place: String(place || '매장').slice(0, 30), hazard: String(hazard || '').slice(0, 120), type: '' });
    return C.saveDoc(s, { custom: custom }).then(function () { return id; });
  }
  function decide(s, x, v) {
    RA.busy(true, '저장하는 중');
    var job;
    if (x.t === 'area') {
      var p = { areas: {} };
      job = (v === 'add' ? addCustom(s, x.label.split(' · ')[0], x.text) : Promise.resolve(''))
        .then(function (id) { p.areas[x.k] = { dec: v, itemId: id || '' }; return C.saveStep(s, 'patrol', p, true); });
    } else {
      var ref = evRef(s).collection('opinions').doc(x.o.id);
      if (v === 'no') job = ref.update({ status: '미반영' }).then(function () { x.o.status = '미반영'; });
      else if (v === 'have') job = ref.update({ status: '반영', itemId: 'have' }).then(function () { x.o.status = '반영'; x.o.itemId = 'have'; });
      else job = addCustom(s, x.o.task || '근로자 의견', x.o.text).then(function (id) { return ref.update({ status: '반영', itemId: id }).then(function () { x.o.status = '반영'; x.o.itemId = id; }); });
    }
    return job.then(function () { RA.busy(false); }, function (e) { RA.busy(false); throw e; });
  }

  function attend(s, dir) {
    attendStep(s, 'pre', { n: 3, kick: '3단계 · 의견 모으기', title: '오늘 이야기를<br>함께한 분을 눌러 주세요', dir: dir, back: function () { pre(s, 'back'); }, next: function () { photo3(s); } });
  }
  // 함께한 사람 확인 (모든 참여 단계 공통) · o: n(단계 번호), kick, title, dir, back, next
  function attendStep(s, step, o) {
    var ppl = T.people;
    W.show(kick(o.kick) + '<h2>' + o.title + '</h2>' +
      '<p class="d">QR을 찍은 분은 미리 눌러 뒀어요.<br><b>실제로 함께한 분만</b> 남겨 주세요.</p>' +
      (ppl.length ? '<div class="choice many">' + ppl.map(function (p, i) { return '<button type="button" data-i="' + i + '"' + (p.att && p.att[step] ? ' class="sel"' : '') + '>' + esc(p.name) + '</button>'; }).join('') + '</div>'
        : '<div class="wwarn">아직 참여 등록한 근로자가 없어요. 2단계 둘러보기에서 QR을 찍게 해 주세요.</div>') +
      W.foot({ prev: '이전', next: '맞아요', dis: !ppl.some(function (p) { return p.att && p.att[step]; }) }),
      C.opt(s, o.n, { dir: o.dir, back: o.back }));
    W.$$('.choice.many button').forEach(function (b) {
      b.onclick = function () {
        var p = ppl[+b.getAttribute('data-i')], v = !b.classList.contains('sel'), u = {};
        u['att.' + step] = v;
        b.classList.toggle('sel', v);
        evRef(s).collection('people').doc(p.id).update(u).then(function () { p.att = p.att || {}; p.att[step] = v; }, function (e) { b.classList.toggle('sel', !v); RA.toast(err(e)); })
          .then(function () { W.$('#wNext').disabled = !ppl.some(function (q) { return q.att && q.att[step]; }); });
      };
    });
    W.$('#wNext').onclick = o.next;
  }
  function photo3(s, dir) {
    var st = stepOf(s, 'pre'), pb;
    W.show(kick('3단계 · 의견 모으기') + '<h2>이야기 나눈 모습을<br><em>사진</em>으로 남겨요</h2>' +
      '<div class="psec"><b>사전회의 사진</b><small>지금 못 찍으면 나중에 올려도 돼요.<br>최종 제출 전에는 꼭 있어야 해요.</small><div id="pBox"></div></div>' +
      W.foot({ prev: '이전', next: '의견 모으기 끝' }),
      C.opt(s, 3, { dir: dir, back: function () { attend(s, 'back'); } }));
    pb = PH.box(W.$('#pBox'), { code: s.code, step: 'pre', ids: st.photos || [], onChange: function (ids) { return C.saveStep(s, 'pre', { photos: ids }, true); } });
    W.$('#wNext').onclick = function () {
      if (pb.busy()) { RA.toast('사진을 올리는 중이에요. 잠시만 기다려 주세요.'); return; }
      closeMeet(s, 'patrol'); closeMeet(s, 'pre');
      C.saveStep(s, 'pre', { done: true, doneAt: TS() }).then(function () { opDone(s); }).catch(function () { });
    };
  }
  function opDone(s) {
    var got = stepOf(s, 'patrol').areas || {};
    var all = T.ops.length + AREAS.filter(function (a) { return got[a[0]] && got[a[0]].r === 'risk'; }).length;
    var added = ((s._eval && s._eval.custom) || []).length;
    W.cele(C.opt(s, 4, {
      title: '의견을 모았어요!',
      msg: (all ? '찾은 위험과 의견 <b>' + all + '개</b>를 정리했어요.<br>' : '') + (added ? '평가표에 <b>' + added + '개</b>를 새로 넣었어요.<br>' : '') + '이제 <b>항목마다 위험한 정도</b>를 정해요.',
      kick: '다음 · 4단계', next: '위험 정하기', list: ['항목을 하나씩 보면서', '"이렇게 하고 있나요?"에 답하면 돼요', '근로자와 같이 정해 주세요'],
      btn: '위험 정하기', go: function () { C.next4(s); },
      btn2: '나중에 할게요', go2: function () { C.home(s); }, back: function () { C.home(s, 'back'); }
    }));
  }

  return {
    start2: start2, start3: start3, areas: areas,
    // 4단계 이후에서 같이 씀
    load: load, meet: meet, live: live, closeMeet: closeMeet, qrSvg: qrSvg, joinUrl: joinUrl, names: names, attendStep: attendStep,
    people: function () { return T ? T.people : []; }
  };
};
