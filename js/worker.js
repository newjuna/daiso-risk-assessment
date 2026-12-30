/* 매장 위험성평가 · R1.4 근로자 화면 (QR로 들어옴 · 주소 ?j=회의번호)
 * - 매장명 확인 → 이름 + 개인정보 동의 → 참여 등록
 * - 의견 남기기 (선택)
 * - 결과 공유 단계: 평가 결과를 보고 "확인했습니다"
 */
window.WorkerApp = function (RA) {
  'use strict';
  var db = RA.db, auth = RA.auth, esc = RA.esc;
  var $ = function (s) { return document.querySelector(s); };
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };
  var TASKS = ['진열', '입고·하차', '계산대', '창고', '운반 장비', '매장 바닥·통로', '고객 응대', '기타'];
  var mid = '', meet = null, me = null, started = false;

  function pRef() { return db.collection('evals').doc(meet.eid).collection('people').doc(auth.currentUser.uid); }

  function boot(id) { mid = id; RA.view.innerHTML = '<p class="desc">불러오는 중…</p>'; }
  function onAuth(u) {
    if (!u) {
      if (started) return;
      started = true;
      auth.signInAnonymously().catch(function (e) { fail('접속하지 못했습니다 (' + esc(e.code || e) + '). 새로 고침해 주세요.'); });
      return;
    }
    load();
  }
  function fail(msg) {
    RA.busy(false);
    RA.view.innerHTML = '<h1>위험성평가<br><em>참여</em></h1><p class="help show">' + msg + '</p>';
  }
  function load() {
    RA.busy(true, '불러오는 중');
    db.collection('meets').doc(mid).get().then(function (d) {
      if (!d.exists) throw new Error('none');
      meet = d.data();
      return pRef().get().then(function (p) {
        RA.busy(false);
        me = p.exists ? p.data() : null;
        if (!me) renderJoin();
        else if (meet.step === 'share') renderShare();
        else renderJoined();
      });
    }).catch(function () { fail('QR 사용 시간이 지났거나 닫힌 회의입니다.<br>점장님께 QR을 다시 띄워 달라고 해 주세요.'); });
  }
  function head(sub) {
    return '<p class="qrstore">' + esc(meet.storeName) + ' · ' + esc(meet.stepName) + '</p><h1>위험성평가<br><em>' + sub + '</em></h1>';
  }

  /* ---------- 참여 등록 ---------- */
  function renderJoin() {
    RA.view.innerHTML = head('참여 등록') +
      '<section class="box"><h2>우리 매장이 맞나요?</h2><p class="bigname">' + esc(meet.storeName) + '</p>' +
      '<div class="seg"><label><input type="radio" name="wOk" value="1"><span>네, 맞아요</span></label><label><input type="radio" name="wOk" value="0"><span>아니에요</span></label></div></section>' +
      '<div id="wForm" hidden>' +
      '<section class="box"><h2>이름</h2><input id="wName" class="inp" maxlength="20" placeholder="이름을 적어 주세요" autocomplete="name"></section>' +
      '<section class="box"><h2>개인정보 수집·이용 동의</h2>' +
      '<table class="agree"><tr><th>수집 항목</th><td>이름</td></tr><tr><th>목적</th><td>위험성평가 참여 기록 (산업안전보건법)</td></tr><tr><th>보존 기간</th><td>5년</td></tr></table>' +
      '<p class="muted">동의하지 않을 수 있으며, 이 경우 참여 기록이 남지 않습니다.</p>' +
      '<label class="chip"><input type="checkbox" id="wAgree"><span>위 내용에 동의합니다</span></label></section>' +
      '<p class="help" id="wErr"></p><button class="btn" type="button" id="wGo">참여 등록</button></div>' +
      '<p class="help" id="wNo">점장님께 QR을 다시 확인해 달라고 해 주세요.</p>';
    Array.prototype.forEach.call(document.querySelectorAll('input[name="wOk"]'), function (x) {
      x.onchange = function () { var ok = x.value === '1'; $('#wForm').hidden = !ok; $('#wNo').classList.toggle('show', !ok); if (ok) $('#wName').focus(); };
    });
    $('#wGo').onclick = function () {
      var name = $('#wName').value.trim(), err = $('#wErr');
      if (!name) { err.textContent = '이름을 적어 주세요.'; err.classList.add('show'); return; }
      if (!$('#wAgree').checked) { err.textContent = '개인정보 수집·이용에 동의해야 참여 등록이 됩니다.'; err.classList.add('show'); return; }
      var att = {}; att[meet.step] = true;
      RA.busy(true, '등록하는 중');
      pRef().set({ name: name.slice(0, 20), agree: true, agreeAt: TS(), mid: mid, step: meet.step, joinedAt: TS(), att: att })
        .then(function () { return pRef().get(); })
        .then(function (p) { me = p.data(); RA.busy(false); if (meet.step === 'share') renderShare(); else renderOpinion(true); })
        .catch(function (e) { RA.busy(false); err.textContent = '등록하지 못했습니다 (' + (e.code || e) + '). QR 사용 시간이 지났을 수 있습니다.'; err.classList.add('show'); });
    };
  }
  function renderJoined() {
    RA.view.innerHTML = head('참여') +
      '<div class="okbox"><b>' + esc(me.name) + '님은 이미 참여 등록되어 있습니다.</b><br>오늘 참석 여부는 점장님이 확인합니다.</div>' +
      '<button class="btn" type="button" id="wOp">의견 남기기</button>';
    $('#wOp').onclick = function () { renderOpinion(false); };
  }

  /* ---------- 의견 ---------- */
  function renderOpinion(first) {
    RA.view.innerHTML = head('의견') +
      (first ? '<div class="okbox"><b>' + esc(me.name) + '님, 참여 등록했습니다.</b></div>' : '') +
      '<section class="box"><h2>위험하다고 느낀 점이 있나요?</h2><p class="muted">없으면 아래 "의견 없음"을 눌러 주세요.</p>' +
      '<p class="fl">관련 작업 (선택)</p><div class="chips">' + TASKS.map(function (t) { return '<label class="chip"><input type="radio" name="wTask" value="' + t + '"><span>' + t + '</span></label>'; }).join('') + '</div>' +
      '<p class="fl">내용</p><textarea id="wText" class="inp" maxlength="300" placeholder="예: 창고 랙 위쪽 박스가 흔들려요"></textarea></section>' +
      '<p class="help" id="wErr"></p>' +
      '<button class="btn" type="button" id="wSend">의견 보내기</button><button class="btn ghost" type="button" id="wNone">의견 없음 · 끝내기</button>';
    $('#wNone').onclick = renderDone;
    $('#wSend').onclick = function () {
      var text = $('#wText').value.trim(), task = (document.querySelector('input[name="wTask"]:checked') || {}).value || '';
      if (!text) { $('#wErr').textContent = '내용을 적어 주세요.'; $('#wErr').classList.add('show'); return; }
      RA.busy(true, '보내는 중');
      db.collection('evals').doc(meet.eid).collection('opinions').add({ uid: auth.currentUser.uid, name: me.name, mid: mid, step: meet.step, task: task, text: text.slice(0, 300), at: TS(), status: '', itemId: '' })
        .then(function () {
          RA.busy(false);
          RA.view.innerHTML = head('의견') + '<div class="okbox"><b>의견을 보냈습니다. 고맙습니다.</b><br>점장님이 확인해서 평가에 반영합니다.</div>' +
            '<button class="btn ghost" type="button" id="wMore">의견 더 보내기</button><button class="btn" type="button" id="wEnd">끝내기</button>';
          $('#wMore').onclick = function () { renderOpinion(false); };
          $('#wEnd').onclick = renderDone;
        })
        .catch(function (e) { RA.busy(false); $('#wErr').textContent = '보내지 못했습니다 (' + (e.code || e) + ')'; $('#wErr').classList.add('show'); });
    };
  }
  function renderDone() {
    RA.view.innerHTML = head('참여') + '<div class="okbox"><b>참여해 주셔서 고맙습니다.</b><br>이 화면은 닫으셔도 됩니다. 결과 공유 때 점장님이 다시 QR을 띄우면 찍어 주세요.</div>';
  }

  /* ---------- 결과 공유 ---------- */
  function renderShare() {
    RA.busy(true, '평가 결과 불러오는 중');
    db.collection('evals').doc(meet.eid).get().then(function (d) {
      RA.busy(false);
      var doc = d.exists ? d.data() : {}, E = window.EvalApp(RA);
      var list = E.applicable({ equip: doc.equip || [] }, doc), items = doc.items || {};
      var act = list.filter(function (it) { var x = items[it.id]; return x && (x.r === '상' || x.r === '중'); });
      var keep = list.filter(function (it) { var x = items[it.id]; return it.ok && x && x.r !== 'na'; });
      RA.view.innerHTML = head('결과 공유') +
        '<p class="desc">우리 매장에서 찾은 위험 <b>' + list.length + '개</b> 중 개선이 필요한 위험은 <b class="red">' + act.length + '개</b>입니다.</p>' +
        '<section class="box"><h2>개선하는 위험</h2>' + (act.length ? act.map(function (it) {
          var x = items[it.id], done = x.after && x.r2 === '하';
          return '<div class="shr"><div><span class="lv ' + (x.r === '상' ? 'h' : 'm') + '">' + esc(x.r) + '</span> <b>' + esc(it.hazard) + '</b></div>' +
            '<p>개선: ' + esc(x.fix || '') + '</p><small>' + (done ? '개선 완료' : '완료 예정 ' + esc(x.due || '')) + '</small></div>';
        }).join('') : '<p class="muted">없습니다.</p>') + '</section>' +
        '<section class="box"><h2>모두 지켜 주세요</h2><ul class="keep">' + keep.map(function (it) { return '<li><b>' + esc(it.place) + '</b> ' + esc(it.ok) + '</li>'; }).join('') + '</ul></section>' +
        (me.shared ? '<div class="okbox"><b>확인 완료</b> · ' + esc(me.name) + '님</div>'
          : '<p class="help" id="wErr"></p><button class="btn" type="button" id="wOk2">위 내용을 확인했습니다</button>');
      if ($('#wOk2')) $('#wOk2').onclick = function () {
        RA.busy(true, '저장하는 중');
        pRef().update({ shared: TS() }).then(function () { me.shared = true; RA.busy(false); renderShare(); })
          .catch(function (e) { RA.busy(false); $('#wErr').textContent = '저장하지 못했습니다 (' + (e.code || e) + ')'; $('#wErr').classList.add('show'); });
      };
      window.scrollTo(0, 0);
    }).catch(function (e) { fail('평가 결과를 불러오지 못했습니다 (' + esc(e.code || e) + ')'); });
  }

  return { boot: boot, onAuth: onAuth };
};
