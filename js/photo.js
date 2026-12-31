/* 매장 위험성평가 · R2.0 사진
 * - 올리기 전에 줄임 (긴 쪽 1024px · JPEG 품질 0.6 · 한 장 약 80~150KB)
 * - 중계 Apps Script를 거쳐 안전보건팀 구글 드라이브 매장 폴더에 저장
 * - 단계 참여 사진 칸: 찍기 · 보기 · 지우기 (지운 사진은 드라이브 휴지통으로)
 */
window.RAPhoto = (function () {
  'use strict';
  var GS = (window.APP_CONFIG && window.APP_CONFIG.APPS_SCRIPT_URL) || '';
  var cache = {};
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function call(payload) {
    if (!GS) return Promise.reject(new Error('사진 저장 설정 전입니다. 안전보건팀에 문의해 주세요.'));
    var u = window.firebase && firebase.auth().currentUser;
    if (!u) return Promise.reject(new Error('로그인 정보가 없습니다.'));
    return u.getIdToken().then(function (t) {
      payload.idToken = t;
      return fetch(GS, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
    }).then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw new Error(j.error || '사진 서버 오류'); return j.data; });
  }

  /* ---------- 줄이기: ① createImageBitmap ② 이미지 태그 ③ 못 열면 JPEG 원본(3MB 이하) ---------- */
  function toJpeg(src, w, h) {
    var max = 1024, s = Math.min(1, max / Math.max(w, h));
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6);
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
      if (heic) throw new Error('아이폰 HEIC 사진은 열 수 없어요. 아이폰 설정 → 카메라 → 포맷 → "높은 호환성"으로 바꾼 뒤 다시 찍어 주세요.');
      throw new Error('이 사진은 열 수 없어요. 카메라로 다시 찍어 주세요.');
    });
  }

  /* ---------- 올리기 · 보기 · 휴지통 ---------- */
  // 단계 참여 사진 (step: notice 사전안내 · patrol 순회점검 · pre 사전회의 · decide 위험성결정 · check 이행확인 · share 결과공유)
  function upStep(code, step, data) {
    return call({ op: 'upload', code: code, evalId: code + '-first', kind: 'step', step: step, data: data.split(',')[1] })
      .then(function (r) { cache[r.fileId] = data; return r.fileId; });
  }
  // 항목 사진 (kind: before 조치 전 · after 조치 후) · no: 평가표 번호, place: 작업·장소
  function upItem(code, itemId, kind, no, place, data) {
    return call({ op: 'upload', code: code, evalId: code + '-first', itemId: itemId, kind: kind, no: no, place: place, data: data.split(',')[1] })
      .then(function (r) { cache[r.fileId] = data; return r.fileId; });
  }
  function get(code, id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    return call({ op: 'get', code: code, fileId: id }).then(function (d) { cache[id] = 'data:' + (d.type || 'image/jpeg') + ';base64,' + d.data; return cache[id]; });
  }
  function trash(code, ids) {
    ids = (ids || []).filter(Boolean);
    if (!ids.length || !GS) return;
    call({ op: 'trash', code: code, fileIds: ids }).catch(function () { });
  }

  /* ---------- 단계 참여 사진 칸 ----------
   * o: code, step, ids(저장된 사진 번호), max(기본 3), onChange(새 번호 목록) → Promise (저장)
   */
  function box(el, o) {
    var ids = (o.ids || []).slice(), max = o.max || 3, working = false, msg = '';
    function draw() {
      el.innerHTML = '<div class="pgrid">' +
        ids.map(function (id, i) {
          return '<div class="pth">' + (cache[id] ? '<img src="' + cache[id] + '" alt="">' : '<span>사진 ' + (i + 1) + '<br><small>불러오는 중</small></span>') +
            '<button type="button" class="px" data-x="' + i + '" aria-label="사진 지우기">✕</button></div>';
        }).join('') +
        (ids.length < max ? '<label class="padd' + (working ? ' busy' : '') + (o.wide ? ' wide' : '') + '"><span>' + (working ? '올리는 중…' : ids.length ? '＋<br>한 장 더' : (o.label || '📷<br>사진 찍기')) + '</span>' +
          '<input type="file" accept="image/*" hidden' + (working ? ' disabled' : '') + '></label>' : '') +
        '</div>' + (msg ? '<p class="pmsg">' + msg + '</p>' : '');
      var inp = el.querySelector('input[type=file]');
      if (inp) inp.onchange = function (ev) { var f = ev.target.files && ev.target.files[0]; if (f) add(f); };
      Array.prototype.forEach.call(el.querySelectorAll('[data-x]'), function (b) { b.onclick = function () { del(+b.getAttribute('data-x')); }; });
    }
    function add(f) {
      working = true; msg = '사진을 줄이는 중이에요…'; draw();
      shrink(f).then(function (data) {
        msg = '올리는 중이에요. 잠시만 기다려 주세요.'; draw();
        return o.upload ? o.upload(data) : upStep(o.code, o.step, data);
      }).then(function (id) {
        var next = ids.concat([id]);
        return Promise.resolve(o.onChange ? o.onChange(next) : null).then(function () { ids = next; msg = '저장했어요.'; }, function (e) { trash(o.code, [id]); throw e; });
      }).catch(function (e) {
        msg = '<span class="red">사진을 올리지 못했어요. ' + esc(e && e.message ? e.message : e) + '</span>';
      }).then(function () { working = false; draw(); });
    }
    function del(i) {
      if (working || !confirm('이 사진을 지울까요?')) return;
      var id = ids[i], next = ids.filter(function (x, k) { return k !== i; });
      working = true; draw();
      Promise.resolve(o.onChange ? o.onChange(next) : null).then(function () { ids = next; trash(o.code, [id]); msg = '지웠어요.'; })
        .catch(function () { msg = '<span class="red">지우지 못했어요. 다시 눌러 주세요.</span>'; })
        .then(function () { working = false; draw(); });
    }
    // 저장된 사진은 한 장씩 불러와서 작게 보여 줌
    function loadAll(k) {
      if (k >= ids.length) return;
      if (cache[ids[k]]) { loadAll(k + 1); return; }
      get(o.code, ids[k]).then(function () { if (el.isConnected !== false) draw(); }).catch(function () { }).then(function () { loadAll(k + 1); });
    }
    draw(); loadAll(0);
    return { busy: function () { return working; }, ids: function () { return ids.slice(); } };
  }

  return { shrink: shrink, upStep: upStep, upItem: upItem, get: get, trash: trash, box: box, call: call };
})();
