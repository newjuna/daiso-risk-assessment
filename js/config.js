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
  VERSION: 'R2.2',
  // 마스터 계정 (firestore.rules 의 isMaster 와 같아야 함)
  MASTER_EMAILS: ['zxcv6309@gmail.com'],
  // 사진 저장용 중계 Apps Script 주소 (02_AppsScript_중계/Relay.gs · "위험성평가 사진 중계")
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwK9Zzi6u9vP3p3QN1_g0eHjLTJLPIhcYPjLt6cMdt01M3X0vhmXVP6K1SBREhB16_S/exec',
  // 기존 매장(오픈한 지 오래된 매장)의 최초평가 기한 · 예: '2027-03-31' · 비워 두면 기한을 보여 주지 않음
  // 신규 매장은 오픈일 + 30일로 자동 계산
  EXISTING_DUE: ''
};
