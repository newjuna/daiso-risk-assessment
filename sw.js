// 홈 화면 앱 설치용 (화면은 항상 최신 파일을 받음 · 저장해 두지 않음)
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () {});
