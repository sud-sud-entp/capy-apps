/**
 * ============================================================
 * Capy Minigames — 메인 앱 & 로비 컨트롤러
 * ============================================================
 * - 게임 허브 ↔ 게임별 로비(AI 상/중/하, 랜덤매칭, 대기실 대결 신청) ↔ 게임 아레나 전환
 * - 모든 등록된 미니게임(CapyHub.getGames())을 동일한 인터페이스로 자동 연결
 */

(function () {
  const { Sound, AVATARS, randomNickname, escapeHtml } = window.CapyHub;

  const state = {
    view: 'hub', // 'hub' | 'lobby' | 'game'
    selectedGameId: null,
    selectedDifficulty: 'medium', // 'easy' | 'medium' | 'hard'
    profile: loadProfile(),
    lobbyPlayers: [],
    inWaitingRoom: false,
    isQueuing: false,
    pendingChallengeTarget: null,
    incomingInvite: null,
    activeGameInstance: null,
    activeMatchContext: null
  };

  const net = new window.CapyNetwork();

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem('capy_minigames_profile') || 'null');
      if (saved && saved.nickname) {
        return saved;
      }
    } catch (e) {
      // ignore
    }
    const created = {
      nickname: randomNickname(),
      avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)].id
    };
    saveProfile(created);
    return created;
  }

  function saveProfile(p) {
    try {
      localStorage.setItem('capy_minigames_profile', JSON.stringify(p));
    } catch (e) {
      // ignore
    }
  }

  function getAvatarMeta(avatarId) {
    return AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
  }

  // DOM 헬퍼
  const $ = (id) => document.getElementById(id);

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    const txt = $('toastMsg');
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  // ==========================================================
  // 뷰 전환
  // ==========================================================
  function showView(viewName) {
    state.view = viewName;
    $('viewHub').classList.toggle('hidden', viewName !== 'hub');
    $('viewLobby').classList.toggle('hidden', viewName !== 'lobby');
    $('viewGame').classList.toggle('hidden', viewName !== 'game');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderProfileChip() {
    const av = getAvatarMeta(state.profile.avatar);
    $('headerAvatarEmoji').textContent = av.emoji;
    $('headerNickname').textContent = state.profile.nickname;
  }

  // ==========================================================
  // 1. 게임 허브 (등록된 미니게임 카드 자동 렌더링)
  // ==========================================================
  function renderHub() {
    const games = window.CapyHub.getGames();
    $('gameCountBadge').textContent = String(games.length);

    const cards = games.map((g) => `
      <button type="button" data-open-game="${escapeHtml(g.id)}"
        class="capy-card capy-card-interactive p-5 sm:p-6 text-left flex flex-col justify-between group cursor-pointer w-full">
        <div>
          <div class="flex items-start justify-between gap-3 mb-4">
            <div class="w-16 h-16 rounded-2xl bg-amber-100 border-2 border-amber-300 overflow-hidden shrink-0 group-hover:scale-105 transition-transform">
              ${g.iconSvg}
            </div>
            <span class="text-[11px] font-bold px-2.5 py-1 rounded-full ${g.badgeColor || 'bg-amber-50 text-amber-800 border border-amber-200'}">
              ${escapeHtml(g.tag)}
            </span>
          </div>
          <h4 class="text-xl font-extrabold text-stone-900 group-hover:text-amber-700 transition-colors mb-1.5 font-cute">
            ${escapeHtml(g.title)}
          </h4>
          <p class="text-xs sm:text-sm text-stone-600 leading-relaxed mb-4">
            ${escapeHtml(g.description)}
          </p>
          <div class="flex flex-wrap gap-1.5 mb-5">
            ${g.supportsAI ? '<span class="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-stone-100 text-stone-700">🤖 AI 상·중·하</span>' : ''}
            ${g.supportsMultiplayer ? '<span class="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800">🎲 랜덤매칭</span>' : ''}
            ${g.supportsMultiplayer ? '<span class="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800">🚪 대기실 1:1</span>' : ''}
          </div>
        </div>
        <div class="pt-3 border-t border-stone-100 flex items-center justify-between text-xs font-bold text-amber-700">
          <span>게임 입장하기</span>
          <span class="group-hover:translate-x-1 transition-transform">→</span>
        </div>
      </button>
    `).join('');

    const addSlot = `
      <button type="button" id="btnOpenAddGameGuide"
        class="rounded-3xl border-2 border-dashed border-amber-300/90 hover:border-amber-500 bg-white/55 hover:bg-white p-6 text-center flex flex-col items-center justify-center min-h-[240px] transition group cursor-pointer">
        <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-2xl font-bold mb-3 group-hover:scale-105 transition-transform">
          +
        </div>
        <p class="text-sm font-bold text-stone-800 mb-1">새 미니게임 추가하기</p>
        <p class="text-xs text-stone-500 leading-relaxed max-w-[220px]">
          <code class="px-1 py-0.5 bg-amber-50 rounded text-amber-800">js/games/</code>에 파일 1개만 추가하면 로비와 멀티플레이가 자동 연결됩니다
        </p>
      </button>
    `;

    $('gameGrid').innerHTML = cards + addSlot;

    document.querySelectorAll('[data-open-game]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openGameLobby(btn.getAttribute('data-open-game'));
      });
    });

    const addBtn = $('btnOpenAddGameGuide');
    if (addBtn) {
      addBtn.addEventListener('click', () => openModal('addGameModal'));
    }
  }

  // ==========================================================
  // 2. 게임별 로비 (AI 상/중/하 · 랜덤매칭 · 대기실 1:1 대결)
  // ==========================================================
  function openGameLobby(gameId) {
    const game = window.CapyHub.getGame(gameId);
    if (!game) return;

    cleanupActiveGame();
    state.selectedGameId = gameId;
    state.selectedDifficulty = 'medium';
    state.inWaitingRoom = false;
    state.isQueuing = false;
    state.pendingChallengeTarget = null;
    state.lobbyPlayers = [];

    $('lobbyGameIcon').innerHTML = game.iconSvg;
    $('lobbyGameTitle').textContent = game.title;
    $('lobbyGameDesc').textContent = game.description;
    $('lobbyGameControls').textContent = game.controlsHint || '';

    renderDifficultyButtons(game);
    renderQueueUI();
    renderWaitingRoomUI();
    showView('lobby');

    // 로비 접속 시 기본적으로 대기실 접속자 목록 구독 (대기실 입장 버튼으로 내 상태 전환)
    net.enterLobby(gameId);
    state.inWaitingRoom = true;
    renderWaitingRoomUI();
  }

  function renderDifficultyButtons(game) {
    const labels = game.aiLabels || {
      easy: { label: '하', desc: '입문' },
      medium: { label: '중', desc: '보통' },
      hard: { label: '상', desc: '고수' }
    };
    const keys = [
      { key: 'easy', pill: 'bg-sky-100 text-sky-800' },
      { key: 'medium', pill: 'bg-emerald-100 text-emerald-800' },
      { key: 'hard', pill: 'bg-rose-100 text-rose-800' }
    ];

    $('aiDifficultyGrid').innerHTML = keys.map(({ key, pill }) => {
      const info = labels[key];
      const active = state.selectedDifficulty === key;
      return `
        <button type="button" data-diff="${key}"
          class="capy-btn p-3 text-center flex flex-col items-center justify-center gap-1 ${active ? 'bg-amber-200 ring-2 ring-amber-500' : 'bg-white hover:bg-amber-50'}">
          <span class="text-xl font-black text-stone-900 font-cute">${escapeHtml(info.label)}</span>
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${pill}">${escapeHtml(info.desc)}</span>
        </button>
      `;
    }).join('');

    document.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedDifficulty = btn.getAttribute('data-diff');
        renderDifficultyButtons(game);
      });
    });
  }

  function renderQueueUI() {
    const btnStart = $('btnStartRandom');
    const btnCancel = $('btnCancelRandom');
    const boxStatus = $('randomQueueStatus');
    if (state.isQueuing) {
      btnStart.classList.add('hidden');
      btnCancel.classList.remove('hidden');
      boxStatus.classList.remove('hidden');
    } else {
      btnStart.classList.remove('hidden');
      btnCancel.classList.add('hidden');
      boxStatus.classList.add('hidden');
    }
  }

  function renderWaitingRoomUI() {
    const toggleBtn = $('btnToggleWaitingRoom');
    const listWrap = $('waitingRoomList');
    const countBadge = $('waitingCountBadge');
    const localHint = $('localMultiTip');

    if (localHint) {
      localHint.classList.toggle('hidden', net.mode === 'firebase');
    }

    if (!state.inWaitingRoom) {
      toggleBtn.textContent = '🚪 대기실 입장하기';
      toggleBtn.className = 'capy-btn px-4 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-stone-900';
      countBadge.textContent = '0명';
      listWrap.innerHTML = `
        <div class="text-center py-8 text-xs text-stone-500">
          대기실에 입장하면 현재 접속 중인 플레이어를 보고 대결을 신청할 수 있어요!
        </div>
      `;
      return;
    }

    toggleBtn.textContent = '대기실 입장 중 (나가기)';
    toggleBtn.className = 'capy-btn px-3.5 py-2 text-xs font-bold bg-emerald-100 hover:bg-emerald-200 text-emerald-900';

    const others = state.lobbyPlayers.filter((p) => p.id !== net.playerId);
    countBadge.textContent = `${state.lobbyPlayers.length}명 접속 중`;

    if (others.length === 0) {
      listWrap.innerHTML = `
        <div class="text-center py-7 px-4 bg-amber-50/50 rounded-2xl border border-dashed border-amber-300">
          <p class="text-sm font-bold text-stone-700 mb-1">아직 다른 접속자가 없어요 🍊</p>
          <p class="text-xs text-stone-500 leading-relaxed">
            ${net.mode === 'firebase'
              ? '친구에게 이 페이지 링크를 공유하고 같은 게임 대기실로 들어오라고 해보세요!'
              : '지금은 로컬 테스트 모드예요. <strong>새 탭에서 이 페이지를 하나 더 열면</strong> 바로 상대방이 여기에 나타납니다!'}
          </p>
        </div>
      `;
      return;
    }

    listWrap.innerHTML = others.map((p) => {
      const av = getAvatarMeta(p.avatar);
      const isBusy = p.status === 'playing';
      const isQueuing = p.status === 'queuing';
      const isPending = state.pendingChallengeTarget === p.id;
      const statusBadge = isBusy
        ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-stone-200 text-stone-600">게임 중</span>'
        : isQueuing
          ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">매칭 중</span>'
          : '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">대기 중</span>';

      return `
        <div class="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white border border-amber-200/90 hover:border-amber-400 transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-lg shrink-0">
              ${av.emoji}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-sm font-bold text-stone-900 truncate">${escapeHtml(p.nickname)}</span>
                ${statusBadge}
              </div>
              <p class="text-[11px] text-stone-400">${escapeHtml(av.label)}</p>
            </div>
          </div>
          <button type="button" data-challenge="${escapeHtml(p.id)}"
            ${isBusy || isPending ? 'disabled' : ''}
            class="capy-btn px-3.5 py-2 text-xs font-bold shrink-0 ${isPending ? 'bg-amber-100 text-amber-800' : 'bg-amber-500 hover:bg-amber-400 text-white'}">
            ${isPending ? '응답 대기중...' : '⚔️ 대결 신청'}
          </button>
        </div>
      `;
    }).join('');

    document.querySelectorAll('[data-challenge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-challenge');
        const target = state.lobbyPlayers.find((p) => p.id === targetId);
        if (!target) return;
        state.pendingChallengeTarget = target.id;
        net.sendChallenge(target, state.selectedGameId);
        renderWaitingRoomUI();
        showToast(`⚔️ ${target.nickname}님에게 대결을 신청했어요! 수락을 기다리는 중...`);
      });
    });
  }

  // ==========================================================
  // 3. 게임 실행 (AI 모드 / 온라인 1:1 모드)
  // ==========================================================
  function startAIGame() {
    const game = window.CapyHub.getGame(state.selectedGameId);
    if (!game) return;

    net.leaveQueue();
    state.isQueuing = false;
    cleanupActiveGame();

    const diffMap = { easy: '하 (입문)', medium: '중 (보통)', hard: '상 (고수)' };
    const matchCtx = {
      mode: 'ai',
      difficulty: state.selectedDifficulty,
      isHost: true,
      mySide: 'left', // 오목: black(선공), 배구: left(왼쪽)
      me: { ...state.profile, id: net.playerId },
      opponent: {
        id: 'ai',
        nickname: `카피바라 AI (${diffMap[state.selectedDifficulty]})`,
        avatar: state.selectedDifficulty === 'hard' ? 'spa' : state.selectedDifficulty === 'medium' ? 'star' : 'leaf'
      }
    };

    launchGameArena(game, matchCtx);
  }

  function startOnlineGame(room) {
    const game = window.CapyHub.getGame(room.gameId);
    if (!game) return;

    state.selectedGameId = room.gameId;
    state.isQueuing = false;
    state.pendingChallengeTarget = null;
    cleanupActiveGame();

    const isHost = room.hostId === net.playerId;
    const matchCtx = {
      mode: 'multiplayer',
      roomId: room.roomId,
      isHost,
      mySide: isHost ? 'left' : 'right',
      me: isHost ? room.hostInfo : room.guestInfo,
      opponent: isHost ? room.guestInfo : room.hostInfo
    };

    Sound.notify();
    showToast(`🎉 ${matchCtx.opponent.nickname}님과 매칭되었습니다!`);
    launchGameArena(game, matchCtx);
  }

  function launchGameArena(game, matchCtx) {
    state.activeMatchContext = matchCtx;
    showView('game');

    $('arenaGameTitle').textContent = game.title;
    $('arenaModeBadge').textContent = matchCtx.mode === 'ai'
      ? `🤖 AI 대전 · 난이도 ${matchCtx.difficulty === 'hard' ? '상' : matchCtx.difficulty === 'medium' ? '중' : '하'}`
      : (net.mode === 'firebase' ? '🌐 실시간 온라인 대전' : '🧪 로컬 2탭 멀티 대전');

    const leftPlayer = matchCtx.isHost ? matchCtx.me : matchCtx.opponent;
    const rightPlayer = matchCtx.isHost ? matchCtx.opponent : matchCtx.me;
    const leftAv = getAvatarMeta(leftPlayer.avatar);
    const rightAv = getAvatarMeta(rightPlayer.avatar);

    $('arenaP1Avatar').textContent = leftAv.emoji;
    $('arenaP1Name').textContent = `${leftPlayer.nickname}${matchCtx.isHost ? ' (나)' : ''}`;
    $('arenaP2Avatar').textContent = rightAv.emoji;
    $('arenaP2Name').textContent = `${rightPlayer.nickname}${!matchCtx.isHost ? ' (나)' : ''}`;

    $('arenaEmoteBar').classList.toggle('hidden', matchCtx.mode !== 'multiplayer');
    $('arenaStatusText').textContent = '게임 준비 완료!';

    const container = $('gameStageContainer');
    container.innerHTML = '';

    const gameCtx = {
      container,
      mode: matchCtx.mode,
      difficulty: matchCtx.difficulty || 'medium',
      isHost: matchCtx.isHost,
      me: matchCtx.me,
      opponent: matchCtx.opponent,
      Sound,
      setStatus: (text) => {
        $('arenaStatusText').textContent = text;
      },
      showToast,
      sendEvent: (payload) => {
        if (matchCtx.mode === 'multiplayer') net.sendEvent(payload);
      },
      sendRealtimeState: (s) => {
        if (matchCtx.mode === 'multiplayer') net.sendRealtimeState(s);
      },
      sendRealtimeInput: (inp) => {
        if (matchCtx.mode === 'multiplayer') net.sendRealtimeInput(inp);
      }
    };

    state.activeGameInstance = game.mount(gameCtx);
  }

  function cleanupActiveGame() {
    if (state.activeGameInstance && typeof state.activeGameInstance.destroy === 'function') {
      try {
        state.activeGameInstance.destroy();
      } catch (e) {
        console.error(e);
      }
    }
    state.activeGameInstance = null;
    state.activeMatchContext = null;
    if ($('gameStageContainer')) {
      $('gameStageContainer').innerHTML = '';
    }
  }

  function exitGameToLobby() {
    if (state.activeMatchContext && state.activeMatchContext.mode === 'multiplayer') {
      net.leaveRoom(true);
    }
    cleanupActiveGame();
    if (state.selectedGameId) {
      openGameLobby(state.selectedGameId);
    } else {
      showView('hub');
    }
  }

  // ==========================================================
  // 4. 네트워크 이벤트 핸들러 연결
  // ==========================================================
  net.on({
    onModeChange: (mode, label) => {
      const badge = $('connectionBadge');
      if (!badge) return;
      if (mode === 'firebase') {
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span><span>온라인 멀티 연결됨</span>`;
        badge.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 cursor-pointer hover:bg-emerald-200 transition';
      } else {
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-500 inline-block"></span><span>로컬 테스트 모드</span>`;
        badge.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 cursor-pointer hover:bg-amber-200 transition';
      }
      renderWaitingRoomUI();
    },

    onPresenceUpdate: (players) => {
      state.lobbyPlayers = players || [];
      if (state.view === 'lobby') {
        renderWaitingRoomUI();
      }
    },

    onInviteReceived: (invite) => {
      if (state.view === 'game') {
        net.declineChallenge(invite);
        return;
      }
      const game = window.CapyHub.getGame(invite.gameId);
      const av = getAvatarMeta(invite.fromAvatar);
      state.incomingInvite = invite;
      $('inviteFromAvatar').textContent = av.emoji;
      $('inviteFromName').textContent = invite.fromNickname;
      $('inviteGameName').textContent = game ? game.title : invite.gameId;
      Sound.notify();
      openModal('inviteModal');
    },

    onInviteResponse: (accepted) => {
      state.pendingChallengeTarget = null;
      if (!accepted) {
        showToast('상대방이 대결 신청을 거절했어요 😅');
        renderWaitingRoomUI();
      }
    },

    onMatchFound: (room) => {
      closeModal('inviteModal');
      startOnlineGame(room);
    },

    onEvent: (msg) => {
      if (msg.kind === 'emote') {
        showToast(`상대방 감정표현: ${msg.emoji}`);
        Sound.notify();
        return;
      }
      if (state.activeGameInstance && typeof state.activeGameInstance.onMessage === 'function') {
        state.activeGameInstance.onMessage(msg);
      }
    },

    onRealtimeState: (s) => {
      if (state.activeGameInstance && typeof state.activeGameInstance.onRealtimeState === 'function') {
        state.activeGameInstance.onRealtimeState(s);
      }
    },

    onRealtimeInput: (inp) => {
      if (state.activeGameInstance && typeof state.activeGameInstance.onRealtimeInput === 'function') {
        state.activeGameInstance.onRealtimeInput(inp);
      }
    },

    onOpponentLeave: () => {
      showToast('상대방이 게임에서 나갔습니다.');
      if (state.activeGameInstance && typeof state.activeGameInstance.onOpponentLeave === 'function') {
        state.activeGameInstance.onOpponentLeave();
      }
    },

    onError: (msg) => showToast(msg)
  });

  // ==========================================================
  // 5. 모달 제어 (프로필, 초대, Firebase 온라인 설정, 새 게임 추가)
  // ==========================================================
  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('flex');
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add('hidden');
    el.classList.remove('flex');
  }

  function openProfileModal() {
    $('inputNickname').value = state.profile.nickname;
    $('avatarPickerGrid').innerHTML = AVATARS.map((a) => `
      <button type="button" data-pick-avatar="${a.id}"
        class="p-2.5 rounded-2xl border-2 text-center transition cursor-pointer ${state.profile.avatar === a.id ? 'border-amber-500 bg-amber-100' : 'border-stone-200 bg-white hover:bg-stone-50'}">
        <div class="text-2xl mb-1">${a.emoji}</div>
        <div class="text-[11px] font-bold text-stone-700">${a.label}</div>
      </button>
    `).join('');

    document.querySelectorAll('[data-pick-avatar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.profile.avatar = btn.getAttribute('data-pick-avatar');
        openProfileModal();
      });
    });

    openModal('profileModal');
  }

  function openFirebaseModal() {
    const cur = window.getEffectiveFirebaseConfig() || {};
    $('fbDatabaseUrl').value = cur.databaseURL || '';
    $('fbApiKey').value = cur.apiKey || '';
    $('fbProjectId').value = cur.projectId || '';
    openModal('firebaseModal');
  }

  // ==========================================================
  // 6. DOM 이벤트 바인딩 & 부팅
  // ==========================================================
  function bindEvents() {
    $('btnBackToHub').addEventListener('click', () => {
      net.leaveLobby();
      state.inWaitingRoom = false;
      state.isQueuing = false;
      state.selectedGameId = null;
      showView('hub');
    });

    $('btnStartAI').addEventListener('click', startAIGame);

    $('btnStartRandom').addEventListener('click', () => {
      state.isQueuing = true;
      state.inWaitingRoom = true;
      renderQueueUI();
      renderWaitingRoomUI();
      net.startRandomMatch(state.selectedGameId);
      showToast('🎲 랜덤 매칭 상대를 찾고 있어요...');
    });

    $('btnCancelRandom').addEventListener('click', () => {
      state.isQueuing = false;
      net.leaveQueue();
      renderQueueUI();
      showToast('랜덤 매칭을 취소했습니다.');
    });

    $('btnToggleWaitingRoom').addEventListener('click', () => {
      if (state.inWaitingRoom) {
        state.inWaitingRoom = false;
        state.isQueuing = false;
        net.leaveLobby();
        renderQueueUI();
        renderWaitingRoomUI();
      } else {
        state.inWaitingRoom = true;
        net.enterLobby(state.selectedGameId);
        renderWaitingRoomUI();
        showToast('🚪 대기실에 입장했습니다!');
      }
    });

    $('btnExitArena').addEventListener('click', exitGameToLobby);

    // 감정표현 버튼
    document.querySelectorAll('[data-emote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emoji = btn.getAttribute('data-emote');
        net.sendEvent({ kind: 'emote', emoji });
        showToast(`감정표현 전송: ${emoji}`);
      });
    });

    // 사운드 토글
    $('btnToggleSound').addEventListener('click', () => {
      Sound.enabled = !Sound.enabled;
      $('btnToggleSound').textContent = Sound.enabled ? '🔊' : '🔇';
      showToast(Sound.enabled ? '효과음이 켜졌습니다' : '효과음이 꺼졌습니다');
    });

    // 프로필 모달
    $('btnOpenProfile').addEventListener('click', openProfileModal);
    $('btnCloseProfile').addEventListener('click', () => closeModal('profileModal'));
    $('btnRandomNick').addEventListener('click', () => {
      $('inputNickname').value = randomNickname();
    });
    $('btnSaveProfile').addEventListener('click', () => {
      const nick = $('inputNickname').value.trim() || randomNickname();
      state.profile.nickname = nick.slice(0, 14);
      saveProfile(state.profile);
      renderProfileChip();
      net.updateProfile(state.profile);
      closeModal('profileModal');
      showToast(`🍊 닉네임이 "${state.profile.nickname}"(으)로 변경되었어요!`);
    });

    // 대결 신청 수신 모달
    $('btnAcceptInvite').addEventListener('click', () => {
      if (!state.incomingInvite) return;
      const inv = state.incomingInvite;
      state.incomingInvite = null;
      closeModal('inviteModal');
      net.acceptChallenge(inv);
    });
    $('btnDeclineInvite').addEventListener('click', () => {
      if (!state.incomingInvite) return;
      const inv = state.incomingInvite;
      state.incomingInvite = null;
      closeModal('inviteModal');
      net.declineChallenge(inv);
    });

    // 온라인(Firebase) 설정 모달
    $('connectionBadge').addEventListener('click', openFirebaseModal);
    $('btnCloseFirebase').addEventListener('click', () => closeModal('firebaseModal'));
    $('btnSaveFirebase').addEventListener('click', () => {
      const databaseURL = $('fbDatabaseUrl').value.trim();
      const apiKey = $('fbApiKey').value.trim();
      const projectId = $('fbProjectId').value.trim();
      if (!databaseURL) {
        showToast('Database URL을 입력해주세요!');
        return;
      }
      const cfg = { databaseURL, apiKey: apiKey || 'demo', projectId: projectId || 'capy-minigames' };
      try {
        localStorage.setItem('capy_minigames_firebase_cfg', JSON.stringify(cfg));
      } catch (e) {
        // ignore
      }
      net.init(state.profile);
      if (state.selectedGameId && state.inWaitingRoom) {
        net.enterLobby(state.selectedGameId);
      }
      closeModal('firebaseModal');
      showToast('🌐 Firebase 온라인 멀티플레이에 연결되었습니다!');
    });
    $('btnResetFirebase').addEventListener('click', () => {
      try {
        localStorage.removeItem('capy_minigames_firebase_cfg');
      } catch (e) {
        // ignore
      }
      net.init(state.profile);
      if (state.selectedGameId && state.inWaitingRoom) {
        net.enterLobby(state.selectedGameId);
      }
      closeModal('firebaseModal');
      showToast('🧪 로컬 테스트 모드로 전환되었습니다.');
    });

    // 새 게임 추가 모달
    $('btnCloseAddGame').addEventListener('click', () => closeModal('addGameModal'));
    $('btnCloseAddGameBottom').addEventListener('click', () => closeModal('addGameModal'));

    // 모달 배경 클릭 시 닫기
    ['profileModal', 'firebaseModal', 'addGameModal'].forEach((id) => {
      $(id).addEventListener('click', (e) => {
        if (e.target === $(id)) closeModal(id);
      });
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    renderProfileChip();
    renderHub();
    bindEvents();
    net.init(state.profile);
    showView('hub');
  });
})();
