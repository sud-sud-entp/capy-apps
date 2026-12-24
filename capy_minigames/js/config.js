/**
 * ============================================================
 * Capy Minigames 설정 파일 (Firebase Realtime Database 연동)
 * ============================================================
 *
 * [온라인 멀티플레이 활성화 방법]
 * 1. Firebase 콘솔(https://console.firebase.google.com)에서 무료 프로젝트 생성
 * 2. Realtime Database 만들기 → 테스트 모드로 시작
 * 3. 프로젝트 설정 > 웹 앱 추가에서 받은 firebaseConfig 값을 아래에 붙여넣으세요.
 *
 * ※ 아래 databaseURL이 비어 있으면 자동으로 "로컬 멀티플레이 테스트 모드"로 동작합니다!
 *    (같은 브라우저에서 탭 2개를 열면 대기실·랜덤매칭·1:1 대결 신청을 바로 테스트할 수 있어요.)
 */

window.CAPY_CONFIG = {
  // 배포 시 전 세계 온라인 멀티플레이를 켜려면 아래 값을 채워주세요.
  // (또는 앱 화면 우측 상단 "🌐 온라인 설정" 버튼에서 바로 입력해 테스트할 수도 있습니다.)
  firebase: {
    apiKey: '',
    authDomain: 'capyapps-cd048.firebaseapp.com',
    databaseURL: 'https://capyapps-cd048-default-rtdb.firebaseio.com',
    projectId: 'capyapps-cd048',
    appId: ''
  },

  // Presence(대기실) 하트비트 간격 (ms)
  presenceHeartbeatMs: 5000,
  presenceTimeoutMs: 16000,

  // 실시간 게임(배구 등) 상태 전송 주기 (ms)
  realtimeSyncIntervalMs: 36
};

/**
 * 저장된 사용자 설정(localStorage)이 있으면 병합해서 최종 Firebase 설정을 반환합니다.
 */
window.getEffectiveFirebaseConfig = function getEffectiveFirebaseConfig() {
  try {
    const saved = localStorage.getItem('capy_minigames_firebase_cfg');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.databaseURL) {
        return parsed;
      }
    }
  } catch (e) {
    // ignore storage errors
  }
  const base = window.CAPY_CONFIG && window.CAPY_CONFIG.firebase;
  if (base && base.databaseURL && base.databaseURL.trim()) {
    return base;
  }
  return null;
};
