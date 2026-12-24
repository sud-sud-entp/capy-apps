/**
 * ============================================================
 * CapyNetwork — 통합 실시간 멀티플레이어 엔진
 * ============================================================
 * - Firebase Realtime Database 설정이 있으면 → 전 세계 온라인 멀티플레이
 * - 설정이 없으면 → 같은 브라우저 탭 2개로 즉시 테스트 가능한 로컬 멀티플레이
 *
 * 제공 기능 (모든 미니게임 공용):
 * 1. 대기실 접속자 목록 (Presence)
 * 2. 랜덤 매칭 큐 (Random Matchmaking)
 * 3. 대기실 상대방에게 1:1 대결 신청 / 수락 / 거절 (Challenge Invite)
 * 4. 턴제 이벤트 송수신 (sendEvent) & 실시간 게임 상태/입력 동기화 (sendRealtimeState / sendRealtimeInput)
 */

(function () {
  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getTabPlayerId() {
    try {
      let id = sessionStorage.getItem('capy_tab_player_id');
      if (!id) {
        id = uid('capy');
        sessionStorage.setItem('capy_tab_player_id', id);
      }
      return id;
    } catch (e) {
      return uid('capy');
    }
  }

  class CapyNetwork {
    constructor() {
      this.playerId = getTabPlayerId();
      this.profile = {
        id: this.playerId,
        nickname: '카피바라',
        avatar: 'yuzu'
      };
      this.mode = 'local'; // 'firebase' | 'local'
      this.db = null;
      this.fbApp = null;

      this.currentGameId = null;
      this.status = 'hub'; // 'hub' | 'lobby' | 'queuing' | 'playing'
      this.room = null; // { roomId, gameId, hostId, guestId, hostInfo, guestInfo, isHost }

      this.handlers = {
        onModeChange: () => {},
        onPresenceUpdate: () => {},
        onInviteReceived: () => {},
        onInviteResponse: () => {},
        onMatchFound: () => {},
        onEvent: () => {},
        onRealtimeState: () => {},
        onRealtimeInput: () => {},
        onOpponentLeave: () => {},
        onError: () => {}
      };

      // 내부 리스너 정리용
      this._heartbeatTimer = null;
      this._roomCleanupFns = [];
      this._lobbyCleanupFns = [];
      this._bc = null;
      this._storageListener = null;
      this._pendingOutgoingInvite = null;
      this._seenEventIds = new Set();
    }

    on(callbacks) {
      Object.assign(this.handlers, callbacks || {});
    }

    init(profile) {
      this.profile = { ...this.profile, ...profile, id: this.playerId };
      this._teardownDriver();

      const fbConfig = window.getEffectiveFirebaseConfig && window.getEffectiveFirebaseConfig();
      if (fbConfig && fbConfig.databaseURL && typeof window.firebase !== 'undefined') {
        try {
          this._initFirebase(fbConfig);
          this.mode = 'firebase';
          this.handlers.onModeChange('firebase', fbConfig.projectId || fbConfig.databaseURL);
          return;
        } catch (err) {
          console.error('[CapyNetwork] Firebase 초기화 실패, 로컬 모드로 전환:', err);
          this.handlers.onError('Firebase 연결에 실패하여 로컬 테스트 모드로 전환되었습니다.');
        }
      }

      this._initLocal();
      this.mode = 'local';
      this.handlers.onModeChange('local', null);
    }

    updateProfile(partial) {
      this.profile = { ...this.profile, ...partial, id: this.playerId };
      this._publishPresence();
    }

    // ==========================================================
    // 1. 공통 로비 / 대기실 / 매칭 API
    // ==========================================================

    enterLobby(gameId) {
      this.leaveQueue();
      this.currentGameId = gameId;
      this.status = 'lobby';
      this._publishPresence();
      this._subscribeLobby(gameId);
    }

    leaveLobby() {
      this.leaveQueue();
      this.cancelOutgoingInvite();
      this._clearLobbySubscriptions();
      this.currentGameId = null;
      this.status = 'hub';
      this._publishPresence();
    }

    startRandomMatch(gameId) {
      if (!gameId) return;
      this.currentGameId = gameId;
      this.status = 'queuing';
      this._publishPresence();

      if (this.mode === 'firebase') {
        this._fbJoinQueue(gameId);
      } else {
        this._localJoinQueue(gameId);
      }
    }

    leaveQueue() {
      if (this.status === 'queuing') {
        this.status = this.currentGameId ? 'lobby' : 'hub';
        this._publishPresence();
      }
      if (this.mode === 'firebase') {
        this._fbLeaveQueue();
      } else {
        this._localLeaveQueue();
      }
    }

    sendChallenge(targetPlayer, gameId) {
      if (!targetPlayer || targetPlayer.id === this.playerId) return null;
      const invite = {
        id: uid('inv'),
        fromId: this.playerId,
        fromNickname: this.profile.nickname,
        fromAvatar: this.profile.avatar,
        toId: targetPlayer.id,
        toNickname: targetPlayer.nickname,
        gameId: gameId || this.currentGameId,
        status: 'pending',
        createdAt: Date.now()
      };
      this._pendingOutgoingInvite = invite;

      if (this.mode === 'firebase') {
        this._fbSendChallenge(invite);
      } else {
        this._localBroadcast({ type: 'invite', invite });
      }
      return invite;
    }

    cancelOutgoingInvite() {
      const inv = this._pendingOutgoingInvite;
      if (!inv) return;
      this._pendingOutgoingInvite = null;
      if (this.mode === 'firebase') {
        this.db.ref(`capy_minigames/invites/${inv.toId}/${inv.id}`).remove().catch(() => {});
      } else {
        this._localBroadcast({ type: 'invite_cancel', inviteId: inv.id, toId: inv.toId });
      }
    }

    acceptChallenge(invite) {
      if (!invite) return;
      const room = {
        roomId: uid('room'),
        gameId: invite.gameId,
        hostId: invite.fromId,
        guestId: this.playerId,
        hostInfo: {
          id: invite.fromId,
          nickname: invite.fromNickname,
          avatar: invite.fromAvatar
        },
        guestInfo: {
          id: this.playerId,
          nickname: this.profile.nickname,
          avatar: this.profile.avatar
        },
        createdAt: Date.now()
      };

      if (this.mode === 'firebase') {
        this._fbAcceptChallenge(invite, room);
      } else {
        this._localBroadcast({ type: 'invite_response', inviteId: invite.id, accepted: true, toId: invite.fromId, room });
        this._enterRoom(room);
      }
    }

    declineChallenge(invite) {
      if (!invite) return;
      if (this.mode === 'firebase') {
        this.db.ref(`capy_minigames/invites/${this.playerId}/${invite.id}`).update({ status: 'declined' }).catch(() => {});
      } else {
        this._localBroadcast({ type: 'invite_response', inviteId: invite.id, accepted: false, toId: invite.fromId });
      }
    }

    // ==========================================================
    // 2. 방 내부 실시간 통신 API (게임에서 사용)
    // ==========================================================

    sendEvent(payload) {
      if (!this.room) return;
      const msg = {
        id: uid('ev'),
        senderId: this.playerId,
        ts: Date.now(),
        ...payload
      };
      if (this.mode === 'firebase') {
        this.db.ref(`capy_minigames/rooms/${this.room.roomId}/events`).push(msg).catch(() => {});
      } else {
        this._localBroadcast({ type: 'room_event', roomId: this.room.roomId, msg });
      }
    }

    sendRealtimeState(state) {
      if (!this.room) return;
      if (this.mode === 'firebase') {
        this.db.ref(`capy_minigames/rooms/${this.room.roomId}/rtState`).set({
          senderId: this.playerId,
          ts: Date.now(),
          state
        }).catch(() => {});
      } else {
        this._localBroadcast({ type: 'rt_state', roomId: this.room.roomId, senderId: this.playerId, state });
      }
    }

    sendRealtimeInput(input) {
      if (!this.room) return;
      if (this.mode === 'firebase') {
        this.db.ref(`capy_minigames/rooms/${this.room.roomId}/rtInput`).set({
          senderId: this.playerId,
          ts: Date.now(),
          input
        }).catch(() => {});
      } else {
        this._localBroadcast({ type: 'rt_input', roomId: this.room.roomId, senderId: this.playerId, input });
      }
    }

    leaveRoom(notifyOpponent = true) {
      if (!this.room) return;
      const roomId = this.room.roomId;
      if (notifyOpponent) {
        this.sendEvent({ kind: '__leave' });
      }
      if (this.mode === 'firebase' && this.db) {
        this.db.ref(`capy_minigames/rooms/${roomId}/members/${this.playerId}`).remove().catch(() => {});
      }
      this._clearRoomSubscriptions();
      this.room = null;
      this.status = this.currentGameId ? 'lobby' : 'hub';
      this._publishPresence();
    }

    // ==========================================================
    // 3. Firebase Realtime Database 드라이버
    // ==========================================================

    _initFirebase(cfg) {
      const appName = 'capy_minigames_app';
      const existing = firebase.apps.find((a) => a.name === appName);
      if (existing) {
        this.fbApp = existing;
      } else {
        this.fbApp = firebase.initializeApp(cfg, appName);
      }
      this.db = this.fbApp.database();

      // 내 Presence 등록 & 연결 끊길 시 자동 제거
      const myPresRef = this.db.ref(`capy_minigames/presence/${this.playerId}`);
      myPresRef.onDisconnect().remove();

      const myMatchRef = this.db.ref(`capy_minigames/matchNotify/${this.playerId}`);
      myMatchRef.onDisconnect().remove();

      // 내게 오는 매칭 완료 알림 구독
      const onMatchNotify = (snap) => {
        const room = snap.val();
        if (!room || !room.roomId) return;
        myMatchRef.remove().catch(() => {});
        if (!this.room && (this.status === 'queuing' || this.status === 'lobby')) {
          this._fbLeaveQueue();
          this._enterRoom(room);
        }
      };
      myMatchRef.on('value', onMatchNotify);

      // 내게 오는 1:1 대결 초대 구독
      const myInvRef = this.db.ref(`capy_minigames/invites/${this.playerId}`);
      myInvRef.onDisconnect().remove();
      const onInvAdded = (snap) => {
        const inv = snap.val();
        if (!inv || inv.status !== 'pending') return;
        if (Date.now() - (inv.createdAt || 0) > 45000) {
          snap.ref.remove().catch(() => {});
          return;
        }
        this.handlers.onInviteReceived(inv);
      };
      myInvRef.on('child_added', onInvAdded);

      this._driverCleanup = () => {
        myMatchRef.off('value', onMatchNotify);
        myInvRef.off('child_added', onInvAdded);
        myPresRef.remove().catch(() => {});
      };

      this._publishPresence();
      this._heartbeatTimer = setInterval(() => this._publishPresence(), window.CAPY_CONFIG.presenceHeartbeatMs);
    }

    _fbPublishPresence() {
      if (!this.db) return;
      this.db.ref(`capy_minigames/presence/${this.playerId}`).set({
        id: this.playerId,
        nickname: this.profile.nickname,
        avatar: this.profile.avatar,
        gameId: this.currentGameId || '',
        status: this.status,
        lastSeen: Date.now()
      }).catch(() => {});
    }

    _fbSubscribeLobby(gameId) {
      const presRef = this.db.ref('capy_minigames/presence');
      const onPres = (snap) => {
        const raw = snap.val() || {};
        const now = Date.now();
        const timeout = window.CAPY_CONFIG.presenceTimeoutMs;
        const list = Object.values(raw).filter(
          (p) => p && p.id && (now - (p.lastSeen || 0) < timeout) && p.gameId === gameId
        );
        this.handlers.onPresenceUpdate(list);
      };
      presRef.on('value', onPres);
      this._lobbyCleanupFns.push(() => presRef.off('value', onPres));
    }

    _fbJoinQueue(gameId) {
      this._fbLeaveQueue();
      const qRoot = this.db.ref(`capy_minigames/queue/${gameId}`);
      const myQRef = qRoot.child(this.playerId);
      myQRef.onDisconnect().remove();
      myQRef.set({
        id: this.playerId,
        nickname: this.profile.nickname,
        avatar: this.profile.avatar,
        joinedAt: Date.now()
      }).catch(() => {});

      const onQueueVal = (snap) => {
        if (this.status !== 'queuing' || this.room) return;
        const raw = snap.val() || {};
        const now = Date.now();
        const players = Object.values(raw)
          .filter((p) => p && p.id && now - (p.joinedAt || 0) < 60000)
          .sort((a, b) => a.id.localeCompare(b.id));

        if (players.length < 2) return;
        // 사전순 첫 번째 플레이어가 결정론적으로 매칭 성사 (중복 매칭 방지)
        if (players[0].id === this.playerId) {
          const opp = players[1];
          const room = {
            roomId: uid('room'),
            gameId,
            hostId: this.playerId,
            guestId: opp.id,
            hostInfo: { id: this.playerId, nickname: this.profile.nickname, avatar: this.profile.avatar },
            guestInfo: { id: opp.id, nickname: opp.nickname, avatar: opp.avatar },
            createdAt: Date.now()
          };
          qRoot.child(this.playerId).remove().catch(() => {});
          qRoot.child(opp.id).remove().catch(() => {});
          this.db.ref(`capy_minigames/rooms/${room.roomId}/meta`).set(room).then(() => {
            this.db.ref(`capy_minigames/matchNotify/${opp.id}`).set(room).catch(() => {});
            this._enterRoom(room);
          }).catch(() => {});
        }
      };

      qRoot.on('value', onQueueVal);
      this._fbQueueCleanup = () => {
        qRoot.off('value', onQueueVal);
        myQRef.remove().catch(() => {});
      };
    }

    _fbLeaveQueue() {
      if (this._fbQueueCleanup) {
        this._fbQueueCleanup();
        this._fbQueueCleanup = null;
      }
    }

    _fbSendChallenge(invite) {
      const invRef = this.db.ref(`capy_minigames/invites/${invite.toId}/${invite.id}`);
      invRef.onDisconnect().remove();
      invRef.set(invite).catch(() => {});

      const onInvChange = (snap) => {
        const val = snap.val();
        if (!val) return;
        if (val.status === 'accepted' && val.room) {
          invRef.off('value', onInvChange);
          invRef.remove().catch(() => {});
          this._pendingOutgoingInvite = null;
          this.handlers.onInviteResponse(true, val.room);
          this._enterRoom(val.room);
        } else if (val.status === 'declined') {
          invRef.off('value', onInvChange);
          invRef.remove().catch(() => {});
          this._pendingOutgoingInvite = null;
          this.handlers.onInviteResponse(false, null);
        }
      };
      invRef.on('value', onInvChange);
    }

    _fbAcceptChallenge(invite, room) {
      this.db.ref(`capy_minigames/rooms/${room.roomId}/meta`).set(room).then(() => {
        return this.db.ref(`capy_minigames/invites/${this.playerId}/${invite.id}`).update({
          status: 'accepted',
          room
        });
      }).then(() => {
        this._enterRoom(room);
      }).catch(() => {
        this.handlers.onError('방 생성 중 오류가 발생했습니다.');
      });
    }

    _fbSubscribeRoom(room) {
      const base = this.db.ref(`capy_minigames/rooms/${room.roomId}`);
      const myMemberRef = base.child(`members/${this.playerId}`);
      myMemberRef.onDisconnect().remove();
      myMemberRef.set(true).catch(() => {});

      const oppId = room.hostId === this.playerId ? room.guestId : room.hostId;
      const oppMemberRef = base.child(`members/${oppId}`);
      let oppWasPresent = false;
      const onOppMember = (snap) => {
        if (snap.exists()) {
          oppWasPresent = true;
        } else if (oppWasPresent && this.room && this.room.roomId === room.roomId) {
          this.handlers.onOpponentLeave();
        }
      };
      oppMemberRef.on('value', onOppMember);

      const eventsRef = base.child('events');
      const onEv = (snap) => {
        const msg = snap.val();
        if (!msg || msg.senderId === this.playerId) return;
        if (msg.id && this._seenEventIds.has(msg.id)) return;
        if (msg.id) this._seenEventIds.add(msg.id);
        if (msg.kind === '__leave') {
          this.handlers.onOpponentLeave();
        } else {
          this.handlers.onEvent(msg);
        }
      };
      eventsRef.on('child_added', onEv);

      const stateRef = base.child('rtState');
      const onState = (snap) => {
        const val = snap.val();
        if (!val || val.senderId === this.playerId) return;
        this.handlers.onRealtimeState(val.state);
      };
      stateRef.on('value', onState);

      const inputRef = base.child('rtInput');
      const onInput = (snap) => {
        const val = snap.val();
        if (!val || val.senderId === this.playerId) return;
        this.handlers.onRealtimeInput(val.input);
      };
      inputRef.on('value', onInput);

      this._roomCleanupFns.push(() => {
        oppMemberRef.off('value', onOppMember);
        eventsRef.off('child_added', onEv);
        stateRef.off('value', onState);
        inputRef.off('value', onInput);
      });
    }

    // ==========================================================
    // 4. 로컬 멀티플레이 드라이버 (같은 브라우저 탭 2개 즉시 테스트!)
    // ==========================================================

    _initLocal() {
      const CHANNEL_NAME = 'capy_minigames_local_v1';
      const STORAGE_MSG_KEY = 'capy_minigames_local_msg_v1';

      if (typeof BroadcastChannel !== 'undefined') {
        this._bc = new BroadcastChannel(CHANNEL_NAME);
        this._bc.onmessage = (e) => this._handleLocalPacket(e.data);
      }

      // file:// 환경 등 BroadcastChannel 미지원/분리 대비 storage 이벤트 병행
      this._storageListener = (e) => {
        if (e.key === STORAGE_MSG_KEY && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue);
            this._handleLocalPacket(parsed);
          } catch (err) {
            // ignore
          }
        } else if (e.key === 'capy_minigames_local_presence_v1') {
          this._emitLocalPresence();
        }
      };
      window.addEventListener('storage', this._storageListener);

      this._beforeUnload = () => {
        this._localRemovePresence();
        if (this.room) {
          this._localBroadcast({
            type: 'room_event',
            roomId: this.room.roomId,
            msg: { id: uid('ev'), senderId: this.playerId, kind: '__leave' }
          });
        }
      };
      window.addEventListener('beforeunload', this._beforeUnload);

      this._driverCleanup = () => {
        this._localRemovePresence();
        if (this._bc) {
          this._bc.close();
          this._bc = null;
        }
        if (this._storageListener) {
          window.removeEventListener('storage', this._storageListener);
          this._storageListener = null;
        }
        if (this._beforeUnload) {
          window.removeEventListener('beforeunload', this._beforeUnload);
          this._beforeUnload = null;
        }
      };

      this._publishPresence();
      this._heartbeatTimer = setInterval(() => {
        this._publishPresence();
        this._emitLocalPresence();
        if (this.status === 'queuing' && !this.room) {
          this._localTryMatch();
        }
      }, 2200);
    }

    _localBroadcast(packet) {
      const wrapped = { ...packet, _from: this.playerId, _pid: uid('pkt') };
      if (this._bc) {
        try {
          this._bc.postMessage(wrapped);
        } catch (e) {
          // ignore
        }
      }
      try {
        localStorage.setItem('capy_minigames_local_msg_v1', JSON.stringify(wrapped));
      } catch (e) {
        // ignore
      }
    }

    _localGetPresenceMap() {
      try {
        const raw = JSON.parse(localStorage.getItem('capy_minigames_local_presence_v1') || '{}');
        const now = Date.now();
        const cleaned = {};
        Object.keys(raw).forEach((k) => {
          if (raw[k] && now - (raw[k].lastSeen || 0) < 9000) {
            cleaned[k] = raw[k];
          }
        });
        return cleaned;
      } catch (e) {
        return {};
      }
    }

    _localPublishPresence() {
      try {
        const map = this._localGetPresenceMap();
        map[this.playerId] = {
          id: this.playerId,
          nickname: this.profile.nickname,
          avatar: this.profile.avatar,
          gameId: this.currentGameId || '',
          status: this.status,
          lastSeen: Date.now()
        };
        localStorage.setItem('capy_minigames_local_presence_v1', JSON.stringify(map));
        this._localBroadcast({ type: 'presence_ping' });
      } catch (e) {
        // ignore
      }
    }

    _localRemovePresence() {
      try {
        const map = this._localGetPresenceMap();
        delete map[this.playerId];
        localStorage.setItem('capy_minigames_local_presence_v1', JSON.stringify(map));
        this._localBroadcast({ type: 'presence_ping' });
      } catch (e) {
        // ignore
      }
    }

    _emitLocalPresence() {
      if (!this.currentGameId) return;
      const map = this._localGetPresenceMap();
      const list = Object.values(map).filter((p) => p.gameId === this.currentGameId);
      this.handlers.onPresenceUpdate(list);
    }

    _localJoinQueue(gameId) {
      this._localPublishPresence();
      this._emitLocalPresence();
      setTimeout(() => this._localTryMatch(), 250);
    }

    _localLeaveQueue() {
      this._localPublishPresence();
    }

    _localTryMatch() {
      if (this.status !== 'queuing' || this.room || !this.currentGameId) return;
      const map = this._localGetPresenceMap();
      const queuing = Object.values(map)
        .filter((p) => p.gameId === this.currentGameId && p.status === 'queuing')
        .sort((a, b) => a.id.localeCompare(b.id));

      if (queuing.length < 2) return;
      if (queuing[0].id === this.playerId) {
        const opp = queuing[1];
        const room = {
          roomId: uid('room'),
          gameId: this.currentGameId,
          hostId: this.playerId,
          guestId: opp.id,
          hostInfo: { id: this.playerId, nickname: this.profile.nickname, avatar: this.profile.avatar },
          guestInfo: { id: opp.id, nickname: opp.nickname, avatar: opp.avatar },
          createdAt: Date.now()
        };
        this._localBroadcast({ type: 'match_created', toId: opp.id, room });
        this._enterRoom(room);
      }
    }

    _handleLocalPacket(pkt) {
      if (!pkt || pkt._from === this.playerId) return;
      if (pkt._pid && this._seenEventIds.has(pkt._pid)) return;
      if (pkt._pid) {
        this._seenEventIds.add(pkt._pid);
        if (this._seenEventIds.size > 400) {
          const arr = Array.from(this._seenEventIds).slice(-200);
          this._seenEventIds = new Set(arr);
        }
      }

      if (pkt.type === 'presence_ping') {
        this._emitLocalPresence();
        if (this.status === 'queuing' && !this.room) {
          this._localTryMatch();
        }
      } else if (pkt.type === 'match_created' && pkt.toId === this.playerId) {
        if (!this.room && (this.status === 'queuing' || this.status === 'lobby')) {
          this._enterRoom(pkt.room);
        }
      } else if (pkt.type === 'invite' && pkt.invite && pkt.invite.toId === this.playerId) {
        this.handlers.onInviteReceived(pkt.invite);
      } else if (pkt.type === 'invite_response' && pkt.toId === this.playerId) {
        this._pendingOutgoingInvite = null;
        this.handlers.onInviteResponse(pkt.accepted, pkt.room || null);
        if (pkt.accepted && pkt.room) {
          this._enterRoom(pkt.room);
        }
      } else if (pkt.type === 'room_event' && this.room && pkt.roomId === this.room.roomId) {
        if (pkt.msg && pkt.msg.kind === '__leave') {
          this.handlers.onOpponentLeave();
        } else if (pkt.msg) {
          this.handlers.onEvent(pkt.msg);
        }
      } else if (pkt.type === 'rt_state' && this.room && pkt.roomId === this.room.roomId) {
        this.handlers.onRealtimeState(pkt.state);
      } else if (pkt.type === 'rt_input' && this.room && pkt.roomId === this.room.roomId) {
        this.handlers.onRealtimeInput(pkt.input);
      }
    }

    // ==========================================================
    // 5. 공통 내부 유틸
    // ==========================================================

    _publishPresence() {
      if (this.mode === 'firebase') {
        this._fbPublishPresence();
      } else {
        this._localPublishPresence();
      }
    }

    _subscribeLobby(gameId) {
      this._clearLobbySubscriptions();
      if (this.mode === 'firebase') {
        this._fbSubscribeLobby(gameId);
      } else {
        this._emitLocalPresence();
      }
    }

    _enterRoom(room) {
      this._clearRoomSubscriptions();
      this.room = {
        ...room,
        isHost: room.hostId === this.playerId
      };
      this.status = 'playing';
      this._publishPresence();
      if (this.mode === 'firebase') {
        this._fbSubscribeRoom(this.room);
      }
      this.handlers.onMatchFound(this.room);
    }

    _clearLobbySubscriptions() {
      this._lobbyCleanupFns.forEach((fn) => fn());
      this._lobbyCleanupFns = [];
    }

    _clearRoomSubscriptions() {
      this._roomCleanupFns.forEach((fn) => fn());
      this._roomCleanupFns = [];
    }

    _teardownDriver() {
      if (this._heartbeatTimer) {
        clearInterval(this._heartbeatTimer);
        this._heartbeatTimer = null;
      }
      this._clearRoomSubscriptions();
      this._clearLobbySubscriptions();
      this._fbLeaveQueue();
      if (this._driverCleanup) {
        this._driverCleanup();
        this._driverCleanup = null;
      }
    }
  }

  window.CapyNetwork = CapyNetwork;
})();
