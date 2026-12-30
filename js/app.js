/* 매장 위험성평가 · R1.0 연결 확인 화면
 * 1) 화면이 열리는지  2) Firebase 익명 로그인이 되는지  3) 보안 규칙이 읽기를 막는지
 */
(function () {
  var VER = (window.APP_CONFIG && window.APP_CONFIG.VERSION) || '';
  document.getElementById('ver').textContent = VER;

  function set(id, ok, text) {
    var el = document.getElementById(id);
    el.classList.remove('ok', 'ng');
    el.classList.add(ok ? 'ok' : 'ng');
    el.querySelector('.st').textContent = text || (ok ? '정상' : '확인 필요');
  }
  function help(msg) {
    var h = document.getElementById('help');
    h.innerHTML = msg;
    h.style.display = msg ? 'block' : 'none';
  }

  // 1) 화면
  set('c1', true);

  // 2) Firebase
  if (!window.firebase || !window.FIREBASE_CONFIG) {
    set('c2', false);
    set('c3', false, '대기');
    help('Firebase 프로그램을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로 고침해 주세요.');
    return;
  }
  firebase.initializeApp(window.FIREBASE_CONFIG);
  var auth = firebase.auth();
  var db = firebase.firestore();

  auth.signInAnonymously().then(function () {
    set('c2', true);
    // 3) 보안 규칙: 지금 단계에서는 모든 읽기가 막혀야 정상
    return db.collection('_check').doc('ping').get().then(function () {
      set('c3', false, '열려 있음');
      help('보안 규칙이 아직 적용되지 않았습니다. <b>04_Firebase설정/firestore.rules</b> 내용을 Firebase 콘솔 → Firestore → 규칙 탭에 붙여넣고 <b>게시</b>해 주세요.');
    }).catch(function (e) {
      if (e && e.code === 'permission-denied') { set('c3', true); help(''); }
      else { set('c3', false); help('보안 규칙 확인 중 오류: ' + (e && e.code || e)); }
    });
  }).catch(function (e) {
    var code = (e && e.code) || String(e);
    set('c2', false);
    set('c3', false, '대기');
    if (code === 'auth/unauthorized-domain') {
      help('Firebase 콘솔 → Authentication → 설정 → <b>승인된 도메인</b>에 <b>newjuna.github.io</b>를 추가해 주세요.');
    } else if (code === 'auth/admin-restricted-operation' || code === 'auth/operation-not-allowed') {
      help('Firebase 콘솔 → Authentication → 로그인 방법에서 <b>익명</b>을 사용 설정해 주세요.');
    } else {
      help('Firebase 연결 오류: ' + code);
    }
  });

  // 홈 화면 앱 설치용
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
