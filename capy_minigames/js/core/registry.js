/**
 * ============================================================
 * CapyHub — 미니게임 플러그인 레지스트리 & 공용 유틸리티
 * ============================================================
 * 새 미니게임을 추가하려면:
 * 1. js/games/새게임.js 파일을 만들고 CapyHub.registerGame({ ... }) 호출
 * 2. index.html 하단에 <script src="./js/games/새게임.js"></script> 한 줄 추가
 * → 게임 목록 카드, AI 난이도 선택, 랜덤매칭, 대기실 대결 신청이 자동으로 연결됩니다!
 */

(function () {
  const games = [];
  const gameMap = new Map();

  // 간단한 웹 오디오 효과음 합성기 (외부 오디오 파일 없이 가볍게 동작)
  const Sound = {
    enabled: true,
    ctx: null,
    ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    tone(freq, duration = 0.08, type = 'sine', volume = 0.09, slideTo = null) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    },
    stone() {
      this.tone(240, 0.055, 'triangle', 0.14, 110);
    },
    bounce() {
      this.tone(360, 0.07, 'sine', 0.12, 520);
    },
    spike() {
      this.tone(580, 0.11, 'sawtooth', 0.11, 210);
    },
    jump() {
      this.tone(260, 0.08, 'sine', 0.08, 460);
    },
    score() {
      this.tone(523, 0.09, 'triangle', 0.11);
      setTimeout(() => this.tone(659, 0.12, 'triangle', 0.11), 80);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => this.tone(f, 0.15, 'triangle', 0.12), i * 95);
      });
    },
    lose() {
      [392, 349, 294].forEach((f, i) => {
        setTimeout(() => this.tone(f, 0.16, 'sine', 0.1), i * 110);
      });
    },
    notify() {
      this.tone(660, 0.08, 'sine', 0.1);
      setTimeout(() => this.tone(880, 0.1, 'sine', 0.1), 90);
    }
  };

  // 아바타 목록 (카피바라 변형 테마)
  const AVATARS = [
    { id: 'yuzu', label: '유자 카피', emoji: '🍊', color: '#f97316' },
    { id: 'leaf', label: '새싹 카피', emoji: '🌿', color: '#22c55e' },
    { id: 'spa', label: '온천 카피', emoji: '♨️', color: '#ef4444' },
    { id: 'star', label: '별빛 카피', emoji: '⭐', color: '#eab308' },
    { id: 'berry', label: '딸기 카피', emoji: '🍓', color: '#ec4899' },
    { id: 'sky', label: '구름 카피', emoji: '☁️', color: '#0ea5e9' }
  ];

  // 귀여운 기본 닉네임 생성기
  function randomNickname() {
    const adj = ['느긋한', '졸린', '유자얹은', '온천속', '똑똑한', '통통한', '신난', '포근한', '반짝이는'];
    const noun = ['카피바라', '유자바라', '감귤바라', '물개바라', '배구왕', '오목왕', '바라'];
    const a = adj[Math.floor(Math.random() * adj.length)];
    const n = noun[Math.floor(Math.random() * noun.length)];
    const num = Math.floor(10 + Math.random() * 89);
    return `${a}${n}${num}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * 미니게임 등록 API
   * @param {Object} gameDef
   * @param {string} gameDef.id - 고유 영문 ID (예: 'omok', 'volleyball')
   * @param {string} gameDef.title - 표시 이름
   * @param {string} gameDef.tag - 짧은 태그
   * @param {string} gameDef.description - 게임 설명
   * @param {string} gameDef.controlsHint - 조작 안내 문구
   * @param {string} gameDef.badgeColor - 배지 Tailwind 클래스
   * @param {string} gameDef.iconSvg - 카드용 SVG 마크업
   * @param {'turn'|'realtime'} gameDef.syncMode - 턴제('turn') 또는 실시간('realtime')
   * @param {Function} gameDef.mount - (ctx) => { onMessage, onState, onInput, onOpponentLeave, destroy }
   */
  function registerGame(gameDef) {
    if (!gameDef || !gameDef.id || typeof gameDef.mount !== 'function') {
      console.error('[CapyHub] 잘못된 게임 정의:', gameDef);
      return;
    }
    if (gameMap.has(gameDef.id)) {
      console.warn(`[CapyHub] 중복 게임 ID 무시됨: ${gameDef.id}`);
      return;
    }
    const normalized = {
      supportsAI: true,
      supportsMultiplayer: true,
      syncMode: 'turn',
      aiLabels: {
        easy: { label: '하', desc: '입문 · 느긋한 카피바라' },
        medium: { label: '중', desc: '보통 · 똑똑한 카피바라' },
        hard: { label: '상', desc: '고수 · 진심 모드 카피바라' }
      },
      ...gameDef
    };
    games.push(normalized);
    gameMap.set(normalized.id, normalized);
  }

  function getGames() {
    return games.slice();
  }

  function getGame(id) {
    return gameMap.get(id) || null;
  }

  window.CapyHub = {
    registerGame,
    getGames,
    getGame,
    Sound,
    AVATARS,
    randomNickname,
    escapeHtml
  };
})();
