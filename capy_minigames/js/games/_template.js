/**
 * ============================================================
 * 새 미니게임 추가용 템플릿 (복사해서 사용하세요!)
 * ============================================================
 * 사용 방법:
 * 1. 이 파일을 복사해 js/games/my_game.js 로 저장합니다.
 * 2. 아래 id, title, mount 함수를 원하는 게임으로 채웁니다.
 * 3. capy_minigames/index.html 하단에 <script src="./js/games/my_game.js"></script> 한 줄만 추가합니다.
 * → 게임 허브 카드, AI 난이도(하/중/상), 랜덤매칭, 대기실 1:1 대결 신청이 자동으로 연결됩니다!
 */

/*
(function () {
  function mountMyGame(ctx) {
    const {
      container,        // 게임 화면을 그릴 DOM 요소
      mode,             // 'ai' | 'multiplayer'
      difficulty,       // 'easy' | 'medium' | 'hard'
      isHost,           // 멀티플레이 시 왼쪽/선공(true) 또는 오른쪽/후공(false)
      me, opponent,     // 플레이어 정보 { id, nickname, avatar }
      Sound,            // 효과음 유틸 (Sound.win(), Sound.bounce() 등)
      setStatus,        // 상단 안내 문구 변경 함수
      showToast,        // 토스트 알림 함수
      sendEvent,        // 턴제/신뢰성 이벤트 전송 (오목 등)
      sendRealtimeState,// 실시간 상태 브로드캐스트 (호스트 → 게스트)
      sendRealtimeInput // 실시간 입력 전송 (게스트 → 호스트)
    } = ctx;

    container.innerHTML = `<div class="p-6 text-center">여기에 새 게임을 렌더링하세요!</div>`;
    setStatus('게임 시작!');

    return {
      onMessage(msg) {
        // 상대방이 sendEvent()로 보낸 메시지 처리
      },
      onRealtimeState(state) {
        // 호스트가 sendRealtimeState()로 보낸 상태 처리
      },
      onRealtimeInput(input) {
        // 게스트가 sendRealtimeInput()로 보낸 입력 처리
      },
      onOpponentLeave() {
        // 상대방 이탈 처리
      },
      destroy() {
        // requestAnimationFrame, 타이머, 이벤트 리스너 정리
      }
    };
  }

  window.CapyHub.registerGame({
    id: 'my-new-game',
    title: '새 카피바라 게임',
    tag: '장르 태그',
    description: '게임에 대한 간단한 설명을 적어주세요.',
    controlsHint: '조작 방법을 적어주세요.',
    syncMode: 'turn', // 'turn' 또는 'realtime'
    iconSvg: `<svg viewBox="0 0 64 64" class="w-full h-full"><rect width="64" height="64" fill="#fef3c7"/></svg>`,
    mount: mountMyGame
  });
})();
*/
