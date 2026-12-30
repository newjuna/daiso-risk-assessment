/* 매장담당현황 붙여넣기 처리 (R1.1)
 * - 엑셀에서 복사한 글(탭으로 구분)을 읽는다.
 * - 연락처·가맹점주·주소 칸은 버린다. (서버로 보내지 않음)
 * - 병합 셀 때문에 비어 있는 지역·형태·담당자 칸은 위 칸 값으로 채운다.
 * - 직영점·유통점·유통행사만 남기고, 폐점일이 있는 매장(제외 매장)은 뺀다.
 * - 같은 점장(이름+연락처)이 맡은 매장끼리 묶음번호를 붙인다. 연락처는 묶을 때만 쓰고 저장하지 않는다.
 */
(function (root) {
  'use strict';

  // 엑셀 머리글 → 저장 이름 (여기 없는 칸은 모두 버림)
  var KEEP = {
    '매장': 'code', '매장명': 'name', '지역': 'team', '형태': 'type', '오픈일': 'open', '폐점일': 'close',
    '담당자': 'part', '점장': 'mgr', '평수': 'py', '실평수': 'realPy', '창고': 'wh',
    '계약면적(㎡)': 'area', '진열평수': 'dispPy', '출고물류센터': 'center'
  };
  var FILL_DOWN = ['team', 'type', 'part'];
  var SCOPE_TYPES = ['직영점', '유통점', '유통행사'];
  var NUM_FIELDS = ['py', 'realPy', 'wh', 'area', 'dispPy'];
  // sid: 점장 로그인 목록용 무작위 번호 (화면에서 정함)
  var STORE_FIELDS = ['code', 'name', 'team', 'type', 'open', 'part', 'mgr', 'mgrKyeom', 'mgrVacant', 'mgrGroup',
    'py', 'realPy', 'wh', 'area', 'dispPy', 'center', 'sid'];

  function splitTSV(text) {
    var rows = [], row = [], cell = '', q = false, i = 0, n = text.length, c;
    while (i < n) {
      c = text.charAt(i);
      if (q) {
        if (c === '"') { if (text.charAt(i + 1) === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
        cell += c; i++; continue;
      }
      if (c === '"' && cell === '') { q = true; i++; continue; }
      if (c === '\t') { row.push(cell); cell = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
      cell += c; i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function clean(s) { return String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/^'/, '').trim(); }
  function digits(s) { return clean(s).replace(/\D/g, ''); }
  function normDate(s) {
    var m = clean(s).match(/^(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/);
    return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
  }
  function num(s) {
    var t = clean(s).replace(/,/g, '');
    if (t === '') return null;
    var v = Number(t);
    return isFinite(v) ? Math.round(v * 100) / 100 : null;
  }
  function personKey(name) { return clean(name).replace(/\(\s*겸\s*\)/g, '').replace(/\s+/g, ''); }
  function fnv(str, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function groupId(minCode) { return 'g' + fnv('ra|' + minCode, 2166136261) + fnv('ra2|' + minCode, 84696351); }

  function parse(text) {
    var rows = splitTSV(String(text || '')).filter(function (r) { return r.some(function (c) { return clean(c) !== ''; }); });
    var h = -1, i, j;
    for (i = 0; i < Math.min(rows.length, 10); i++) {
      var hs = rows[i].map(clean);
      if (hs.indexOf('매장') >= 0 && hs.indexOf('매장명') >= 0) { h = i; break; }
    }
    if (h < 0) throw new Error('머리글(매장, 매장명 …) 줄을 찾지 못했습니다. 엑셀 첫 줄(머리글)까지 함께 복사해 주세요.');

    var heads = rows[h].map(clean), idx = {}, dropped = [];
    heads.forEach(function (name, k) {
      var f = KEEP[name];
      if (f && idx[f] === undefined) idx[f] = k;
      else if (name && dropped.indexOf(name) < 0) dropped.push(name);
    });
    ['code', 'name', 'type', 'mgr'].forEach(function (f) {
      if (idx[f] === undefined) throw new Error('"' + Object.keys(KEEP).filter(function (k) { return KEEP[k] === f; })[0] + '" 칸이 없습니다. 매장담당현황 전체를 복사했는지 확인해 주세요.');
    });
    var telIdx = heads[idx.mgr + 1] === '연락처' ? idx.mgr + 1 : -1; // 점장 바로 옆 연락처 (묶음용으로만 사용)

    var last = {}, all = [], skipped = 0;
    for (i = h + 1; i < rows.length; i++) {
      var r = rows[i], code = digits(r[idx.code]);
      if (!/^\d{4,6}$/.test(code)) { skipped++; continue; }
      var rec = { code: code };
      Object.keys(idx).forEach(function (f) {
        if (f === 'code') return;
        var v = clean(r[idx[f]]);
        if (FILL_DOWN.indexOf(f) >= 0) { if (v === '') v = last[f] || ''; else last[f] = v; }
        rec[f] = v;
      });
      rec._tel = telIdx >= 0 ? digits(r[telIdx]) : '';
      all.push(rec);
    }

    var ex = { franchise: 0, etc: 0, other: 0, closed: 0 }, stores = [];
    all.forEach(function (s) {
      var head = s.code.charAt(0);
      if (s.type === '가맹점' || head === '4') { ex.franchise++; return; }
      if (s.type === '기타출고' || head === '9') { ex.etc++; return; }
      if (SCOPE_TYPES.indexOf(s.type) < 0) { ex.other++; return; }
      if (clean(s.close) !== '') { ex.closed++; return; }
      stores.push(s);
    });

    // 점장 묶음 (같은 이름 + 같은 연락처 = 같은 사람)
    var groups = {};
    stores.forEach(function (s) {
      var p = personKey(s.mgr);
      s._key = p ? (s._tel ? p + '|' + s._tel : 'solo|' + s.code) : '';
      if (s._key) (groups[s._key] = groups[s._key] || []).push(s.code);
    });
    var out = stores.map(function (s) {
      var codes = s._key ? groups[s._key] : null;
      var o = {
        code: s.code,
        name: s.name || '',
        team: s.team || '',
        type: s.type || '',
        open: normDate(s.open),
        part: s.part || '',
        mgr: personKey(s.mgr),
        mgrKyeom: /겸/.test(s.mgr || '') || (codes ? codes.length > 1 : false),
        mgrVacant: !personKey(s.mgr),
        mgrGroup: codes ? groupId(codes.slice().sort()[0]) : '',
        center: s.center || ''
      };
      NUM_FIELDS.forEach(function (f) { o[f] = num(s[f]); });
      return o;
    });

    var people = Object.keys(groups).length;
    var multi = Object.keys(groups).filter(function (k) { return groups[k].length > 1; }).length;
    return {
      total: all.length, skipped: skipped, excluded: ex, stores: out, dropped: dropped,
      people: people, multi: multi,
      vacant: out.filter(function (s) { return s.mgrVacant; }).length,
      teams: out.map(function (s) { return s.team; }).filter(function (v, k, a) { return v && a.indexOf(v) === k; }).length,
      parts: out.map(function (s) { return s.part; }).filter(function (v, k, a) { return v && a.indexOf(v) === k; }).length
    };
  }

  function eq(a, b) { if (a === undefined) a = null; if (b === undefined) b = null; return a === b; }
  function diff(old, stores) {
    var seen = {}, d = { added: [], removed: [], mgrChanged: [], partChanged: [], changed: [], same: 0 };
    stores.forEach(function (s) {
      seen[s.code] = 1;
      var o = old[s.code];
      if (!o || o.active === false) { d.added.push(s); return; }
      var diffs = STORE_FIELDS.filter(function (f) { return !eq(o[f], s[f]); });
      if (!diffs.length) { d.same++; return; }
      if (!eq(o.mgr, s.mgr)) d.mgrChanged.push({ s: s, from: o.mgr || '(공석)' });
      if (!eq(o.part, s.part)) d.partChanged.push({ s: s, from: o.part || '(없음)' });
      d.changed.push(s);
    });
    Object.keys(old).forEach(function (c) { if (!seen[c] && old[c].active !== false) d.removed.push(old[c]); });
    return d;
  }

  var api = { parse: parse, diff: diff, STORE_FIELDS: STORE_FIELDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StoreParse = api;
})(this);
