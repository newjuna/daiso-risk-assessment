// Firebase 프로젝트 연결값 (공개용 값 · 보안은 Firestore 보안 규칙이 담당)
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDikleN1mDACQeT9xoSu-7UZIWadAt6FUQ",
  authDomain: "daiso-safety-ra.firebaseapp.com",
  projectId: "daiso-safety-ra",
  storageBucket: "daiso-safety-ra.firebasestorage.app",
  messagingSenderId: "902740764026",
  appId: "1:902740764026:web:c183b71a52517ecf5422c3"
};
window.APP_CONFIG = {
  VERSION: 'R1.3',
  // 마스터 계정 (firestore.rules 의 isMaster 와 같아야 함)
  MASTER_EMAILS: ['zxcv6309@gmail.com'],
  // 사진 저장용 중계 Apps Script 주소 (사진 기능을 만들 때 채움)
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwK9Zzi6u9vP3p3QN1_g0eHjLTJLPIhcYPjLt6cMdt01M3X0vhmXVP6K1SBREhB16_S/exec'
};
