/* 매장 위험성평가 · R1.3 위험성평가표 (최초평가)
 * - 사업장 정보(설비·작업·복층)에 맞춰 표준 위험요인으로 평가표를 만든다
 * - 항목마다: 현재 안전조치 → 상·중·하·해당 없음
 *   · 하 / 해당 없음: 현행 유지 (사진 없음)
 *   · 상 / 중: 조치 전 사진 + 감소대책(현상태 유지 불가) + 담당자 + 완료 예정일
 *   · 조치 완료: 조치 후 사진 + 조치 후 위험성 (하가 되어야 완료)
 * - 매장 고유 위험요인 추가
 * - 사진은 Apps Script(02_AppsScript_중계/Relay.gs)를 거쳐 안전보건팀 드라이브에 저장
 */
window.EvalApp = function (RA) {
  'use strict';
  var db = RA.db, auth = RA.auth, esc = RA.esc;
  var $ = function (s) { return document.querySelector(s); };
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };
  var ITEMS = window.RA_ITEMS || [];
  var GS = (window.APP_CONFIG && window.APP_CONFIG.APPS_SCRIPT_URL) || '';
  var DUE = { '상': 14, '중': 30 };
  var KEEP_RE = /현\s*상태\s*유지|현행\s*유지|현상\s*유지/;
  var photoCache = {};

  var cur = null; // { store, site, back, doc, list, filter }

  /* ---------- 계산 ---------- */
  function keys(site) { return (site.equip || []).concat(site.work || []).concat(site.floors === 'multi' ? ['multi'] : []); }
  function applicable(site, doc) {
    var k = keys(site);
    var std = ITEMS.filter(function (it) { return it.when === 'common' || k.indexOf(it.when) >= 0; });
    var custom = ((doc && doc.custom) || []).map(function (c) { return { id: c.id, when: 'custom', place: c.place, hazard: c.hazard, type: c.type || '', ok: '', fix: '' }; });
    return std.concat(custom);
  }
  function stat(d) {
    if (!d || !d.r) return 'todo';
    if (d.r === 'na' || d.r === '하') return 'done';
    if (d.after && d.r2 === '하') return 'done';
    return 'act';
  }
  function summary(site, doc) {
    var list = applicable(site, doc), items = (doc && doc.items) || {}, s = { total: list.length, done: 0, act: 0, todo: 0, high: 0, mid: 0 };
    list.forEach(function (it) { var d = items[it.id]; s[stat(d)]++; if (d && d.r === '상') s.high++; if (d && d.r === '중') s.mid++; });
    return s;
  }
  function evalId(code) { return code + '-first'; }
  function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }

  /* ---------- 사진 ---------- */
  function callGs(payload) {
    if (!GS) return Promise.reject(new Error('사진 저장 설정 전입니다. 안전보건팀에 문의해 주세요.'));
    return auth.currentUser.getIdToken().then(function (t) {
      payload.idToken = t;
      return fetch(GS, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
    }).then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw new Error(j.error || '사진 서버 오류'); return j.data; });
  }
  // 사진 줄이기: ① createImageBitmap ② 이미지 태그 ③ 못 열면 JPEG 원본 그대로(5MB 이하)
  function toJpeg(src, w, h) {
    var max = 1024, s = Math.min(1, max / Math.max(w, h)); // 용량 최소화: 긴 쪽 1024px
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6); // 한 장 약 80~150KB
  }
  function viaBitmap(file) {
    if (!window.createImageBitmap) return Promise.reject(new Error('no bitmap'));
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file); })
      .then(function (b) { var d = toJpeg(b, b.width, b.height); if (b.close) b.close(); return d; });
  }
  function viaImg(file) {
    return new Promise(function (res, rej) {
      var rd = new FileReader();
      rd.onerror = function () { rej(new Error('read')); };
      rd.onload = function () {
        var img = new Image();
        img.onload = function () { try { res(toJpeg(img, img.naturalWidth, img.naturalHeight)); } catch (e) { rej(e); } };
        img.onerror = function () { rej(new Error('decode')); };
        img.src = rd.result;
      };
      rd.readAsDataURL(file);
    });
  }
  function raw(file) {
    return new Promise(function (res, rej) {
      var rd = new FileReader();
      rd.onload = function () { res(rd.result.replace(/^data:[^;,]*/, 'data:image/jpeg')); };
      rd.onerror = function () { rej(new Error('read')); };
      rd.readAsDataURL(file);
    });
  }
  function shrink(file) {
    var type = String(file.type || '').toLowerCase(), name = String(file.name || '').toLowerCase();
    var heic = /heic|heif/.test(type) || /\.(heic|heif)$/.test(name);
    var jpeg = /jpe?g/.test(type) || /\.jpe?g$/.test(name);
    return viaBitmap(file).catch(function () { return viaImg(file); }).catch(function () {
      if (jpeg && file.size <= 3 * 1024 * 1024) return raw(file);
      if (heic) throw new Error('아이폰 HEIC 형식은 열 수 없습니다. 아이폰 설정 → 카메라 → 포맷 → "높은 호환성"으로 바꾼 뒤 다시 찍어 주세요.');
      throw new Error('이 사진 형식은 열 수 없습니다 (' + (type || name.split('.').pop() || '알 수 없음') + '). 카메라로 다시 찍어 주세요.');
    });
  }
  // 사진 칸: el 안에 그림 · state[kind] = 파일 ID
  function photoBox(el, kind, state, it, saved) {
    function draw(src, msg) {
      el.innerHTML =
        (src ? '<img class="ph" src="' + src + '" alt="">' : (state[kind] ? '<button class="phload" type="button">저장된 사진 보기</button>' : '<div class="phempty">사진 없음</div>')) +
        (msg ? '<p class="muted">' + msg + '</p>' : '') +
        '<label class="btn ghost phbtn">' + (state[kind] ? '사진 다시 찍기' : '📷 사진 찍기') + '<input type="file" accept="image/*" capture="environment" hidden></label>';
      var lb = el.querySelector('.phload');
      if (lb) lb.onclick = function () {
        if (photoCache[state[kind]]) { draw(photoCache[state[kind]]); return; }
        draw('', '불러오는 중…');
        callGs({ op: 'get', code: cur.store.code, fileId: state[kind] }).then(function (d) {
          photoCache[state[kind]] = 'data:' + (d.type || 'image/jpeg') + ';base64,' + d.data; draw(photoCache[state[kind]]);
        }).catch(function (e) { draw('', '사진을 불러오지 못했습니다: ' + esc(e.message)); });
      };
      el.querySelector('input').onchange = function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        var prev = state[kind], temp = prev && prev !== saved[kind] ? prev : ''; // 저장 안 한 앞 사진만 바로 휴지통
        state[kind] = ''; state[kind + 'Busy'] = true;
        draw('', '사진 줄이는 중…');
        shrink(f).then(function (data) {
          draw(data, '올리는 중… 끝날 때까지 기다려 주세요.');
          return callGs({ op: 'upload', code: cur.store.code, evalId: evalId(cur.store.code), itemId: it.id, kind: kind, no: itemNo(it), place: it.place, prev: temp, data: data.split(',')[1] })
            .then(function (r) { state[kind] = r.fileId; photoCache[r.fileId] = data; draw(data, '저장됨'); });
        }).catch(function (e) { state[kind] = prev; draw('', '<span class="red">사진을 올리지 못했습니다: ' + esc(e.message) + '</span>'); })
          .then(function () { state[kind + 'Busy'] = false; });
      };
    }
    draw(state[kind] && photoCache[state[kind]] ? photoCache[state[kind]] : '');
  }

  function itemNo(it) { return it.when === 'custom' ? '추가' + it.id.slice(1) : ('0' + (+it.id.slice(1))).slice(-2); }
  function trash(ids) { if (ids.length && GS) callGs({ op: 'trash', code: cur.store.code, fileIds: ids }).catch(function () {}); }
  function trashUnsaved(st, old) { trash(['before', 'after'].map(function (k) { return st[k] && st[k] !== old[k] ? st[k] : ''; }).filter(Boolean)); }

  /* ---------- 열기 ---------- */
  function open(store, site, back) {
    RA.busy(true, '평가표 불러오는 중');
    db.collection('evals').doc(evalId(store.code)).get().then(function (d) {
      cur = { store: store, site: site, back: back, doc: d.exists ? d.data() : null, filter: 'all' };
      RA.busy(false); renderList();
    }).catch(function (e) { RA.busy(false); RA.toast('평가표를 불러오지 못했습니다: ' + (e.code || e)); });
  }
  function save(patch) {
    var ref = db.collection('evals').doc(evalId(cur.store.code));
    var data = { code: cur.store.code, kind: 'first', status: 'draft', equip: keys(cur.site), by: cur.store.mgr || '', uid: auth.currentUser.uid, updatedAt: TS() };
    if (!cur.doc) data.createdAt = TS();
    Object.keys(patch).forEach(function (k) { data[k] = patch[k]; });
    return ref.set(data, { merge: true }).then(function () { return ref.get(); }).then(function (d) { cur.doc = d.data(); });
  }
  // 항목 하나를 통째로 바꿔 저장 (update는 그 자리 값을 전부 바꾸므로 예전 값이 남지 않음)
  function saveItem(id, rec) {
    if (!cur.doc) { var p = { items: {} }; p.items[id] = rec; return save(p); }
    var ref = db.collection('evals').doc(evalId(cur.store.code));
    return ref.update(new firebase.firestore.FieldPath('items', id), rec, 'equip', keys(cur.site), 'uid', auth.currentUser.uid, 'updatedAt', TS())
      .then(function () { return ref.get(); }).then(function (d) { cur.doc = d.data(); });
  }

  /* ---------- 목록 ---------- */
  var LABEL = { todo: '미평가', act: '조치 필요', done: '완료' };
  function badge(d) {
    var s = stat(d);
    if (s === 'todo') return '<span class="tag">미평가</span>';
    if (d.r === 'na') return '<span class="tag">해당 없음</span>';
    if (s === 'done') return '<span class="tag dark">' + (d.r === '하' ? '하 · 현행 유지' : esc(d.r) + ' → 하 완료') + '</span>';
    return '<span class="lv ' + (d.r === '상' ? 'h' : 'm') + '">' + esc(d.r) + '</span><span class="tag red">' + (d.after ? '조치 후 등급 확인' : '조치 필요') + '</span>';
  }
  function renderList() {
    var list = applicable(cur.site, cur.doc), items = (cur.doc && cur.doc.items) || {}, sm = summary(cur.site, cur.doc);
    var pct = sm.total ? Math.round(sm.done * 100 / sm.total) : 0;
    var shown = list.filter(function (it) { return cur.filter === 'all' || stat(items[it.id]) === cur.filter; });
    function group(title, arr) {
      if (!arr.length) return '';
      return '<h3 class="gh">' + title + ' <small>' + arr.length + '</small></h3>' + arr.map(function (it) {
        var n = it.when === 'custom' ? '+' : String(+it.id.slice(1));
        return '<button class="irow" type="button" data-id="' + it.id + '"><span class="no">' + n + '</span><div><small>' + esc(it.place) + '</small><b>' + esc(it.hazard) + '</b><div class="bd">' + badge(items[it.id]) + '</div></div></button>';
      }).join('');
    }
    RA.view.innerHTML =
      '<button class="link back" type="button" id="eBack">‹ 내 매장</button>' +
      '<h1>' + esc(cur.store.name) + '<br><em>위험성평가표</em></h1>' +
      '<p class="desc">최초평가 · 항목을 하나씩 눌러 평가해 주세요.</p>' +
      '<div class="prog"><div class="bar"><i style="width:' + pct + '%"></i></div><p><b>' + sm.done + ' / ' + sm.total + '</b> 완료 · 조치 필요 <b class="red">' + sm.act + '</b> · 미평가 ' + sm.todo + '</p></div>' +
      '<nav class="tabs">' + [['all', '전체 ' + sm.total], ['todo', '미평가 ' + sm.todo], ['act', '조치 필요 ' + sm.act], ['done', '완료 ' + sm.done]].map(function (t) {
        return '<button type="button" data-f="' + t[0] + '"' + (cur.filter === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>';
      }).join('') + '</nav>' +
      group('모든 매장 공통', shown.filter(function (it) { return it.when === 'common'; })) +
      group('우리 매장 설비·작업', shown.filter(function (it) { return it.when !== 'common' && it.when !== 'custom'; })) +
      group('매장에서 추가한 위험', shown.filter(function (it) { return it.when === 'custom'; })) +
      (shown.length ? '' : '<p class="muted">해당하는 항목이 없습니다.</p>') +
      '<button class="btn ghost" type="button" id="eAdd">＋ 목록에 없는 위험 추가</button>' +
      '<p class="note">근로자 참여(QR)는 매장 메뉴의 ③ 근로자 참여에서 합니다. 제출·검토·승인은 다음 버전에서 열립니다.</p>';
    $('#eBack').onclick = function () { cur.back(); };
    $('#eAdd').onclick = renderAdd;
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.onclick = function () { cur.filter = b.getAttribute('data-f'); renderList(); }; });
    Array.prototype.forEach.call(document.querySelectorAll('.irow'), function (b) {
      b.onclick = function () { var id = b.getAttribute('data-id'); renderItem(list.filter(function (x) { return x.id === id; })[0]); };
    });
  }

  /* ---------- 위험 추가 ---------- */
  function renderAdd() {
    RA.view.innerHTML =
      '<button class="link back" type="button" id="aBack">‹ 평가표</button>' +
      '<h1>목록에 없는<br><em>위험 추가</em></h1>' +
      '<p class="desc">근로자 의견이나 순회점검에서 찾은 위험을 적어 주세요.</p>' +
      '<label class="fl" for="aPlace">어디서·무슨 일</label><input id="aPlace" class="inp" maxlength="30" placeholder="예: 후문 계단">' +
      '<label class="fl" for="aHaz">이런 위험이 있어요</label><textarea id="aHaz" class="inp" maxlength="120" placeholder="예: 후문 계단 조명이 어두워 넘어질 수 있음"></textarea>' +
      '<label class="fl" for="aType">다치는 형태 (선택)</label><input id="aType" class="inp" maxlength="20" placeholder="예: 넘어짐">' +
      '<p class="help" id="aErr"></p><button class="btn" id="aSave" type="button">추가하고 평가하기</button>';
    $('#aBack').onclick = renderList;
    $('#aSave').onclick = function () {
      var place = $('#aPlace').value.trim(), hz = $('#aHaz').value.trim(), ty = $('#aType').value.trim();
      if (!place || !hz) { $('#aErr').textContent = '어디서·무슨 일과 위험 내용을 적어 주세요.'; $('#aErr').classList.add('show'); return; }
      var custom = ((cur.doc && cur.doc.custom) || []).slice();
      if (custom.length >= 30) { RA.toast('추가 위험은 30개까지입니다.'); return; }
      var n = 1; custom.forEach(function (c) { n = Math.max(n, +c.id.slice(1) + 1); });
      var it = { id: 'c' + n, place: place, hazard: hz, type: ty };
      custom.push(it);
      RA.busy(true, '추가하는 중');
      save({ custom: custom }).then(function () {
        RA.busy(false);
        renderItem({ id: it.id, when: 'custom', place: place, hazard: hz, type: ty, ok: '', fix: '' });
      }).catch(function (e) { RA.busy(false); RA.toast('추가 오류: ' + (e.code || e)); });
    };
  }

  /* ---------- 항목 평가 ---------- */
  function renderItem(it) {
    var old = ((cur.doc && cur.doc.items) || {})[it.id] || {};
    var st = { before: old.before || '', after: old.after || '' };
    var savedAct = old.r === '상' || old.r === '중';
    var fixes = (it.fix || '').split(/,\s*/).filter(Boolean);
    function seg(name, opts, val) {
      return '<div class="seg rate">' + opts.map(function (o) {
        return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (val === o[0] ? ' checked' : '') + '><span class="' + (o[2] || '') + '">' + o[1] + '</span></label>';
      }).join('') + '</div>';
    }
    RA.view.innerHTML =
      '<button class="link back" type="button" id="iBack">‹ 평가표</button>' +
      '<p class="muted">' + esc(it.place) + (it.type ? ' · ' + esc(it.type) : '') + '</p>' +
      '<h2 class="ih">' + esc(it.hazard) + '</h2>' +
      (it.ok ? '<div class="okline"><small>이렇게 하고 있으면 OK</small><b>' + esc(it.ok) + '</b></div>' : '') +
      '<section class="box"><h2>현재 안전조치</h2><p class="muted">지금 매장에서 하고 있는 것을 적어 주세요.</p>' +
      '<textarea id="iNow" class="inp" maxlength="200" placeholder="' + esc(it.ok || '예: 계단 손잡이 있음') + '">' + esc(old.now || '') + '</textarea>' +
      (it.ok ? '<button class="link" type="button" id="iCopy">OK 내용 그대로 넣기</button>' : '') + '</section>' +
      '<section class="box"><h2>위험성</h2>' +
      seg('iR', [['하', '하', 'l'], ['중', '중', 'm'], ['상', '상', 'h'], ['na', '해당 없음', '']], old.r || '') +
      '<ul class="rhelp"><li><b>하</b> OK 내용이 모두 되어 있다 → 현행 유지</li><li><b>중</b> 일부만 되어 있다 → 30일 안에 개선</li><li><b>상</b> 안 되어 있고 크게 다칠 수 있다 → 바로 작업을 멈추고 14일 안에 개선</li><li><b>해당 없음</b> 우리 매장에는 이 작업·설비가 없다</li></ul>' +
      '<p class="muted">판단이 애매하면 높은 등급으로 정합니다.</p></section>' +
      '<div id="iAct"' + (old.r === '상' || old.r === '중' ? '' : ' hidden') + '>' +
      '<section class="box"><h2>조치 전 사진 <small class="red">필수</small></h2><div id="phB"></div></section>' +
      '<section class="box"><h2>감소대책 <small class="red">필수</small></h2>' +
      (fixes.length ? '<p class="muted">눌러서 넣거나 직접 적어 주세요. "현상태 유지"는 쓸 수 없습니다.</p><div class="chips">' + fixes.map(function (f, i) { return '<button class="sug" type="button" data-i="' + i + '">＋ ' + esc(f) + '</button>'; }).join('') + '</div>' : '<p class="muted">어떻게 고칠지 적어 주세요. "현상태 유지"는 쓸 수 없습니다.</p>') +
      '<textarea id="iFix" class="inp" maxlength="300" placeholder="예: 계단에 미끄럼방지 테이프 부착">' + esc(old.fix || '') + '</textarea>' +
      '<div class="nums" style="margin-top:12px"><label>담당자<span><input id="iOwner" class="inp" maxlength="20" value="' + esc(old.owner || cur.store.mgr || '') + '"></span></label>' +
      '<label>완료 예정일<span><input id="iDue" class="inp" type="date" value="' + esc(old.due || '') + '"></span></label></div></section>' +
      '<section class="box' + (savedAct ? '' : ' dim') + '" id="iDoneBox"><h2>조치 완료</h2>' +
      (savedAct ? '<p class="muted">개선을 마쳤으면 조치 후 사진을 찍고 조치 후 위험성을 골라 주세요.</p><div id="phA"></div>' +
        '<p class="fl">조치 후 위험성</p>' + seg('iR2', [['하', '하', 'l'], ['중', '중', 'm'], ['상', '상', 'h']], old.r2 || '') +
        '<p class="muted">하가 되어야 완료됩니다.</p>'
        : '<p class="muted">먼저 저장한 뒤, 개선을 마치면 여기에서 조치 후 사진을 올립니다.</p>') +
      '</section></div>' +
      '<p class="help" id="iErr"></p>' +
      '<button class="btn" id="iSave" type="button">저장</button>';

    $('#iBack').onclick = function () { trashUnsaved(st, old); renderList(); };
    if ($('#iCopy')) $('#iCopy').onclick = function () { $('#iNow').value = it.ok; };
    Array.prototype.forEach.call(document.querySelectorAll('.sug'), function (b) {
      b.onclick = function () { var t = fixes[+b.getAttribute('data-i')], ta = $('#iFix'); if (ta.value.indexOf(t) < 0) ta.value = (ta.value.trim() ? ta.value.trim() + ', ' : '') + t; };
    });
    photoBox($('#phB'), 'before', st, it, old);
    if ($('#phA')) photoBox($('#phA'), 'after', st, it, old);
    Array.prototype.forEach.call(document.querySelectorAll('input[name="iR"]'), function (x) {
      x.onchange = function () {
        var act = x.value === '상' || x.value === '중';
        $('#iAct').hidden = !act;
        if (act && !$('#iDue').value) $('#iDue').value = addDays(DUE[x.value]);
      };
    });

    $('#iSave').onclick = function () {
      var r = (document.querySelector('input[name="iR"]:checked') || {}).value || '';
      var r2 = (document.querySelector('input[name="iR2"]:checked') || {}).value || '';
      var now = $('#iNow').value.trim(), fix = $('#iFix').value.trim(), owner = $('#iOwner').value.trim(), due = $('#iDue').value;
      var miss = [];
      if (st.beforeBusy || st.afterBusy) miss.push('사진을 올리는 중입니다. 끝난 뒤 저장해 주세요.');
      if (!r) miss.push('위험성 (상·중·하·해당 없음)');
      if (r && r !== 'na' && !now) miss.push('현재 안전조치');
      var act = r === '상' || r === '중';
      if (act) {
        if (!st.before) miss.push('조치 전 사진');
        if (!fix) miss.push('감소대책');
        else if (KEEP_RE.test(fix)) miss.push('감소대책에 "현상태 유지"는 쓸 수 없습니다. 실제로 고칠 내용을 적어 주세요.');
        if (!owner) miss.push('담당자');
        if (!due) miss.push('완료 예정일');
        if (st.after && !r2) miss.push('조치 후 위험성');
        if (r2 && !st.after) miss.push('조치 후 사진');
      }
      var err = $('#iErr');
      if (miss.length) { err.innerHTML = '<b>아래 내용을 확인해 주세요.</b><br>· ' + miss.map(esc).join('<br>· '); err.classList.add('show'); err.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      err.classList.remove('show');
      var rec = { r: r, now: now.slice(0, 200), at: firebase.firestore.Timestamp.now() };
      if (act) {
        rec.fix = fix.slice(0, 300); rec.owner = owner.slice(0, 20); rec.due = due; rec.before = st.before;
        rec.after = st.after || ''; rec.r2 = st.after ? r2 : '';
        if (st.after && r2 === '하') rec.doneAt = old.doneAt || new Date().toISOString().slice(0, 10);
      }
      RA.busy(true, '저장하는 중');
      saveItem(it.id, rec).then(function () {
        // 바뀌거나 빠진 예전 사진은 휴지통으로
        var gone = ['before', 'after'].map(function (k) { return old[k] && old[k] !== (rec[k] || '') ? old[k] : ''; }).filter(Boolean);
        ['before', 'after'].forEach(function (k) { if (st[k] && st[k] !== (rec[k] || '') && st[k] !== old[k]) gone.push(st[k]); });
        trash(gone);
        RA.busy(false);
        if (act && !savedAct) { RA.toast('저장했습니다. 개선을 마치면 조치 후 사진을 올려 주세요.'); renderItem(it); return; }
        RA.toast('저장했습니다.'); renderList();
      }).catch(function (e) {
        RA.busy(false);
        err.innerHTML = '<b>저장하지 못했습니다.</b> (' + esc(e.code || e) + ')'; err.classList.add('show');
      });
    };
    window.scrollTo(0, 0);
  }

  return { open: open, summary: summary, applicable: applicable, stat: stat };
};
