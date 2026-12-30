/* 매장 위험성평가 · R1.4 근로자 참여 (점장 화면)
 * 단계: 순회점검 → 사전회의 → 위험성 결정 회의 → 감소대책 이행 확인 → 결과 공유
 * - 단계마다 QR을 띄우면 근로자가 처음 한 번 참여 등록 (이름 + 개인정보 동의 + 의견)
 * - 다음 단계부터는 점장이 명단에서 실제 참석자만 체크
 * - 결과 공유: 근로자가 QR로 들어와 본인 휴대폰에서 "확인했습니다"
 * - 근로자 의견: 평가표에 추가(반영) 또는 반영 안 함
 */
window.RA_STEPS = [
  ['patrol', '순회점검', '근로자와 함께 매장을 한 바퀴 돌며 위험한 곳을 찾습니다.'],
  ['pre', '사전회의', '순회점검에서 찾은 것과 근로자 의견을 모읍니다.'],
  ['decide', '위험성 결정 회의', '평가표의 상·중·하를 근로자와 함께 정합니다.'],
  ['check', '감소대책 이행 확인', '개선한 내용을 근로자와 함께 확인합니다.'],
  ['share', '결과 공유', '평가 결과와 지켜야 할 사항을 알리고, 근로자가 휴대폰으로 직접 확인합니다.']
];
window.MeetApp = function (RA) {
  'use strict';
  var db = RA.db, auth = RA.auth, esc = RA.esc;
  var $ = function (s) { return document.querySelector(s); };
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };
  var STEPS = window.RA_STEPS, HOURS = 3;
  var cur = null, unsub = [];

  function stop() { unsub.forEach(function (f) { try { f(); } catch (e) { } }); unsub = []; }
  function stepName(k) { var s = STEPS.filter(function (x) { return x[0] === k; })[0]; return s ? s[1] : k; }
  function keys(site) { return (site.equip || []).concat(site.work || []).concat(site.floors === 'multi' ? ['multi'] : []); }
  function evRef() { return db.collection('evals').doc(cur.store.code + '-first'); }
  function fmt(ts) { if (!ts || !ts.toDate) return ''; var d = ts.toDate(); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function rid() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(36)).slice(-2); }).join(''); }
  function ensureEval(patch) {
    var data = { code: cur.store.code, kind: 'first', status: 'draft', equip: keys(cur.site), by: cur.store.mgr || '', uid: auth.currentUser.uid, updatedAt: TS() };
    if (!cur.doc) { data.createdAt = TS(); data.items = {}; }
    Object.keys(patch || {}).forEach(function (k) { data[k] = patch[k]; });
    return evRef().set(data, { merge: true }).then(function () { return evRef().get(); }).then(function (d) { cur.doc = d.data(); });
  }
  function workers() { return (cur.site.regular || 0) + (cur.site.partTime || 0); }

  /* ---------- 열기 ---------- */
  function open(store, site, back) {
    cur = { store: store, site: site, back: back, doc: null, people: [], ops: [] };
    reload().then(renderSteps).catch(function (e) { RA.busy(false); RA.toast('불러오지 못했습니다: ' + (e.code || e)); });
  }
  function reload() {
    RA.busy(true, '불러오는 중');
    return Promise.all([
      evRef().get().then(function (d) { cur.doc = d.exists ? d.data() : null; }),
      evRef().collection('people').get().then(function (q) { cur.people = q.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); }); }),
      evRef().collection('opinions').get().then(function (q) { cur.ops = q.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }).sort(function (a, b) { return ((b.at && b.at.seconds) || 0) - ((a.at && a.at.seconds) || 0); }); })
    ]).then(function () { RA.busy(false); });
  }

  /* ---------- 단계 목록 ---------- */
  function renderSteps() {
    stop();
    var steps = (cur.doc && cur.doc.steps) || {};
    var shared = cur.people.filter(function (p) { return p.shared; }).length;
    var todo = cur.ops.filter(function (o) { return !o.status; }).length;
    RA.view.innerHTML =
      '<button class="link back" type="button" id="mBack">‹ ' + esc(cur.store.name) + '</button>' +
      '<h1>근로자 참여</h1>' +
      '<p class="desc">단계마다 근로자를 모아 QR을 띄워 주세요. 근로자는 처음 한 번만 QR을 찍으면 되고, 다음 단계부터는 점장님이 참석자를 체크합니다.</p>' +
      '<div class="grid"><div><small>근무 인원</small><b>' + workers() + '</b></div><div class="hl"><small>참여 등록</small><b>' + cur.people.length + '</b></div><div><small>결과 공유 확인</small><b>' + shared + '</b></div></div>' +
      '<div class="slist">' + STEPS.map(function (s, i) {
        var st = steps[s[0]], n = cur.people.filter(function (p) { return p.att && p.att[s[0]]; }).length;
        return '<button class="scard" type="button" data-s="' + s[0] + '"><div class="top"><b>' + (i + 1) + '. ' + s[1] + '</b>' +
          (st ? '<span class="tag dark">' + fmt(st.at) + '</span>' : '<span class="tag">미진행</span>') + '</div>' +
          '<small>' + s[2] + '</small>' + (st ? '<div class="stat"><span class="tag">참석 ' + n + '명</span>' + (s[0] === 'share' ? '<span class="tag">확인 ' + shared + '명</span>' : '') + '</div>' : '') + '</button>';
      }).join('') + '</div>' +
      '<button class="card' + (todo ? ' main' : '') + '" type="button" id="mOps" style="margin-top:14px"><b>근로자 의견 ' + cur.ops.length + '건</b><small>' + (todo ? '처리하지 않은 의견 ' + todo + '건 · 평가표에 추가하거나 반영 안 함으로 표시' : '모두 처리했습니다') + '</small></button>' +
      '<p class="note">근로자 참여 기록은 실시규정에 따라 5년 보존됩니다. 실제로 참석한 근로자만 체크해 주세요.</p>';
    $('#mBack').onclick = function () { stop(); cur.back(); };
    $('#mOps').onclick = renderOpinions;
    Array.prototype.forEach.call(document.querySelectorAll('.scard'), function (b) { b.onclick = function () { renderStep(b.getAttribute('data-s')); }; });
    window.scrollTo(0, 0);
  }

  /* ---------- 단계 ---------- */
  function renderStep(step) {
    stop();
    var s = STEPS.filter(function (x) { return x[0] === step; })[0];
    var st = ((cur.doc && cur.doc.steps) || {})[step] || {};
    RA.view.innerHTML =
      '<button class="link back" type="button" id="sBack">‹ 근로자 참여</button>' +
      '<h1>' + s[1] + '</h1><p class="desc">' + s[2] + '</p>' +
      (st.at ? '<p class="muted">진행: ' + fmt(st.at) + '</p>' : '') +
      '<button class="btn" type="button" id="sQr">📱 QR 띄우기</button>' +
      '<p class="muted">근로자가 휴대폰 카메라로 찍으면 참여 등록과 의견 제출을 할 수 있습니다. QR은 ' + HOURS + '시간 동안만 쓸 수 있습니다.</p>' +
      '<section class="box"><h2>참석자 체크</h2><p class="muted">이 단계에 <b>실제로 참석한</b> 근로자만 체크해 주세요. 바로 저장됩니다.</p><div id="sPeople"></div></section>' +
      '<section class="box"><h2>' + (step === 'share' ? '공유한 내용' : '주요 내용') + '</h2>' +
      '<textarea id="sNote" class="inp" maxlength="500" placeholder="' + (step === 'patrol' ? '예: 창고 랙 상단 적재, 후문 계단 조명 어두움 확인' : step === 'share' ? '예: 평가 결과와 감소대책, 사다리 2인 1조 준수 안내' : '예: 근로자 의견 3건 확인, 사다리 항목 중으로 결정') + '">' + esc(st.note || '') + '</textarea>' +
      '<button class="btn ghost" type="button" id="sSave">주요 내용 저장</button></section>';
    $('#sBack').onclick = function () { reload().then(renderSteps); };
    $('#sQr').onclick = function () { startMeet(step); };
    $('#sSave').onclick = function () {
      var p = { steps: {} }; p.steps[step] = { note: $('#sNote').value.trim().slice(0, 500), at: st.at || TS() };
      RA.busy(true, '저장하는 중');
      ensureEval(p).then(function () { RA.busy(false); RA.toast('저장했습니다.'); }).catch(function (e) { RA.busy(false); RA.toast('저장 오류: ' + (e.code || e)); });
    };
    drawPeople(step);
    window.scrollTo(0, 0);
  }
  function drawPeople(step) {
    var box = $('#sPeople'); if (!box) return;
    if (!cur.people.length) { box.innerHTML = '<p class="muted">아직 참여 등록한 근로자가 없습니다. 먼저 QR을 띄워 주세요.</p>'; return; }
    box.innerHTML = '<div class="chips col">' + cur.people.map(function (p, i) {
      return '<label class="chip"><input type="checkbox" data-i="' + i + '"' + (p.att && p.att[step] ? ' checked' : '') + '><span>' + esc(p.name) +
        (step === 'share' ? (p.shared ? ' <small>· 휴대폰 확인 ' + fmt(p.shared) + '</small>' : ' <small class="red">· 휴대폰 확인 전</small>') : '') + '</span></label>';
    }).join('') + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('input'), function (x) {
      x.onchange = function () {
        var p = cur.people[+x.getAttribute('data-i')], v = x.checked;
        var u = {}; u['att.' + step] = v;
        evRef().collection('people').doc(p.id).update(u).then(function () { p.att = p.att || {}; p.att[step] = v; })
          .catch(function (e) { x.checked = !v; RA.toast('저장 오류: ' + (e.code || e)); });
      };
    });
  }

  /* ---------- QR ---------- */
  function startMeet(step) {
    var st = ((cur.doc && cur.doc.steps) || {})[step] || {};
    RA.busy(true, 'QR 준비 중');
    var reuse = st.mid ? db.collection('meets').doc(st.mid).get().then(function (d) {
      var m = d.exists ? d.data() : null;
      return m && m.open && m.expires && m.expires.toMillis() > Date.now() + 10 * 60000 ? st.mid : '';
    }).catch(function () { return ''; }) : Promise.resolve('');
    reuse.then(function (mid) {
      if (mid) return mid;
      mid = rid();
      var exp = firebase.firestore.Timestamp.fromMillis(Date.now() + HOURS * 3600000);
      return db.collection('meets').doc(mid).set({
        code: cur.store.code, eid: cur.store.code + '-first', storeName: cur.store.name, step: step, stepName: stepName(step),
        open: true, expires: exp, by: cur.store.mgr || '', at: TS()
      }).then(function () {
        var p = { steps: {} }; p.steps[step] = { mid: mid, at: st.at || TS(), note: st.note || '' };
        return ensureEval(p);
      }).then(function () { return mid; });
    }).then(function (mid) { RA.busy(false); renderQr(step, mid); })
      .catch(function (e) { RA.busy(false); RA.toast('QR을 만들지 못했습니다: ' + (e.code || e)); });
  }
  function qrSvg(text) {
    if (!window.qrcode) return '<p class="help show">QR 프로그램을 불러오지 못했습니다. 새로 고침해 주세요.</p>';
    var q = window.qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  }
  function renderQr(step, mid) {
    stop();
    var url = location.origin + location.pathname + '?j=' + mid;
    RA.view.innerHTML =
      '<div class="qrwrap"><p class="qrstore">' + esc(cur.store.name) + '</p><h1 class="qrh">' + stepName(step) + '</h1>' +
      '<div class="qrbox">' + qrSvg(url) + '</div>' +
      '<p class="qrtip">휴대폰 카메라로 찍어 주세요</p>' +
      '<div class="qrlive"><b id="qN">0</b>명 참여 · 의견 <b id="qO">0</b>건</div><div id="qNames" class="qrnames"></div></div>' +
      '<button class="btn" type="button" id="qDone">회의 끝내기 (QR 닫기)</button>' +
      '<button class="btn ghost" type="button" id="qBack">QR 그대로 두고 돌아가기</button>';
    unsub.push(evRef().collection('people').onSnapshot(function (q) {
      var all = q.docs.map(function (d) { return d.data(); });
      var here = all.filter(function (p) { return p.mid === mid || (p.att && p.att[step]); });
      if ($('#qN')) $('#qN').textContent = here.length;
      if ($('#qNames')) $('#qNames').innerHTML = here.map(function (p) { return '<span class="tag dark">' + esc(p.name) + '</span>'; }).join(' ');
    }, function () { }));
    unsub.push(evRef().collection('opinions').onSnapshot(function (q) {
      var n = q.docs.filter(function (d) { return d.data().mid === mid; }).length;
      if ($('#qO')) $('#qO').textContent = n;
    }, function () { }));
    $('#qBack').onclick = function () { reload().then(function () { renderStep(step); }); };
    $('#qDone').onclick = function () {
      RA.busy(true, '닫는 중');
      db.collection('meets').doc(mid).update({ open: false }).then(function () { return reload(); }).then(function () { RA.toast('QR을 닫았습니다. 참석자를 확인해 주세요.'); renderStep(step); })
        .catch(function (e) { RA.busy(false); RA.toast('오류: ' + (e.code || e)); });
    };
    window.scrollTo(0, 0);
  }

  /* ---------- 의견 ---------- */
  function renderOpinions() {
    stop();
    RA.view.innerHTML =
      '<button class="link back" type="button" id="oBack">‹ 근로자 참여</button>' +
      '<h1>근로자 의견</h1><p class="desc">평가표에 추가하면 "매장에서 추가한 위험"으로 들어가 평가할 수 있습니다.</p>' +
      (cur.ops.length ? cur.ops.map(function (o, i) {
        return '<section class="box"><p class="muted">' + esc(o.name) + ' · ' + stepName(o.step) + (o.task ? ' · ' + esc(o.task) : '') + ' · ' + fmt(o.at) + '</p>' +
          '<p class="optext">' + esc(o.text) + '</p>' +
          (o.status ? '<span class="tag' + (o.status === '반영' ? ' dark' : '') + '">' + (o.status === '반영' ? '평가표에 추가함' : '반영 안 함') + '</span>'
            : '<div class="seg"><label><button class="btn" type="button" data-a="add" data-i="' + i + '">평가표에 추가</button></label><label><button class="btn ghost" type="button" data-a="no" data-i="' + i + '">반영 안 함</button></label></div>') +
          '</section>';
      }).join('') : '<p class="muted">아직 의견이 없습니다.</p>');
    $('#oBack').onclick = function () { reload().then(renderSteps); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-a]'), function (b) {
      b.onclick = function () {
        var o = cur.ops[+b.getAttribute('data-i')], ref = evRef().collection('opinions').doc(o.id);
        RA.busy(true, '저장하는 중');
        var job;
        if (b.getAttribute('data-a') === 'no') job = ref.update({ status: '미반영' }).then(function () { o.status = '미반영'; });
        else {
          var custom = ((cur.doc && cur.doc.custom) || []).slice();
          if (custom.length >= 30) { RA.busy(false); RA.toast('추가 위험은 30개까지입니다.'); return; }
          var n = 1; custom.forEach(function (c) { n = Math.max(n, +c.id.slice(1) + 1); });
          var id = 'c' + n;
          custom.push({ id: id, place: o.task || '근로자 의견', hazard: String(o.text).slice(0, 120), type: '' });
          job = ensureEval({ custom: custom }).then(function () { return ref.update({ status: '반영', itemId: id }); }).then(function () { o.status = '반영'; o.itemId = id; });
        }
        job.then(function () { RA.busy(false); RA.toast('저장했습니다.'); renderOpinions(); }).catch(function (e) { RA.busy(false); RA.toast('저장 오류: ' + (e.code || e)); });
      };
    });
    window.scrollTo(0, 0);
  }

  function count(doc) { var st = (doc && doc.steps) || {}; return STEPS.filter(function (s) { return st[s[0]]; }).length; }
  return { open: open, stop: stop, count: count };
};
