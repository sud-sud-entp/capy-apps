/**
 * ============================================================
 * 미니게임 2: 카피바라 배구 (Capybara Volleyball)
 * ============================================================
 * - 피카츄 배구와 동일한 핵심 룰:
 *   · 카피바라 몸체에 닿는 각도에 따라 유자 공이 정밀하게 튕김
 *   · 점프 이동 및 점프 중 공 치기 / 파워 스파이크 / 지상 다이빙 리시브 지원
 *   · 네트 충돌, 벽 반사, 바닥 그림자, 15점 선취 승리
 * - AI 난이도 하 / 중 / 상 (낙하지점 궤적 예측 AI)
 * - 실시간 멀티플레이 (호스트 권한 물리 연산 + 게스트 입력 전송 + 보간 렌더링)
 */

(function () {
  const W = 800;
  const H = 500;
  const GROUND_Y = 446;
  const NET_X = W / 2;
  const NET_W = 16;
  const NET_TOP_Y = 272;

  const CAPY_R = 36;
  const BALL_R = 24;

  const GRAVITY = 1580;
  const BALL_GRAVITY = 880;
  const MOVE_SPEED = 365;
  const JUMP_VEL = -655;
  const DIVE_SPEED = 540;
  const MAX_BALL_SPEED = 940;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function mountVolleyball(ctx) {
    const {
      container,
      mode,
      difficulty,
      isHost,
      Sound,
      setStatus,
      showToast,
      sendEvent,
      sendRealtimeState,
      sendRealtimeInput
    } = ctx;

    let winScore = 15;
    let rafId = null;
    let lastTime = performance.now();
    let lastSyncSent = 0;
    let rematchByMe = false;
    let rematchByOpp = false;
    let destroyed = false;

    // 로컬 입력 & 원격 입력
    const localInput = { left: false, right: false, jump: false, action: false };
    const remoteInput = { left: false, right: false, jump: false, action: false };
    let lastSentInputKey = '';

    // 게임 물리 상태 (호스트/AI 모드에서 직접 갱신, 게스트는 수신 후 보간)
    function makeInitialState(serveSide = 'left') {
      return {
        phase: 'playing', // 'playing' | 'point' | 'gameover'
        phaseTimer: 0,
        lastScorer: null,
        winner: null,
        serveSide,
        scoreL: 0,
        scoreR: 0,
        hitFlash: 0,
        impactX: 0,
        p1: {
          x: 185,
          y: GROUND_Y - CAPY_R,
          vx: 0,
          vy: 0,
          facing: 1,
          diving: 0,
          diveDir: 0,
          diveCooldown: 0,
          spikeAnim: 0,
          squash: 0
        },
        p2: {
          x: W - 185,
          y: GROUND_Y - CAPY_R,
          vx: 0,
          vy: 0,
          facing: -1,
          diving: 0,
          diveDir: 0,
          diveCooldown: 0,
          spikeAnim: 0,
          squash: 0
        },
        ball: {
          x: serveSide === 'left' ? 185 : W - 185,
          y: 145,
          vx: 0,
          vy: 0,
          spin: 0,
          angle: 0,
          spiked: false,
          lastTouch: null,
          trail: []
        }
      };
    }

    let sim = makeInitialState('left');
    let renderState = JSON.parse(JSON.stringify(sim));
    let aiNoiseOffset = 0;
    let aiDecisionTimer = 0;

    // UI 렌더링
    container.innerHTML = `
      <div class="flex flex-col items-center gap-4">
        <!-- 점수판 & 조작 안내 바 -->
        <div class="w-full max-w-[820px] flex flex-wrap items-center justify-between gap-2 bg-amber-50/90 border border-amber-200 rounded-2xl px-4 py-2.5">
          <div class="flex items-center gap-2 text-xs sm:text-sm font-bold">
            <span class="px-2.5 py-1 rounded-xl bg-amber-200 text-stone-900">🍊 왼쪽 ${isHost ? '(나)' : '(상대)'}</span>
            <span id="volleyScoreDisplay" class="text-xl sm:text-2xl font-black text-stone-900 px-3 font-cute">0 : 0</span>
            <span class="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-900">🌿 오른쪽 ${!isHost ? '(나)' : (mode === 'ai' ? '(AI)' : '(상대)')}</span>
          </div>
          <div class="flex items-center gap-2 text-xs text-stone-600">
            <span id="volleyWinGoalBadge" class="font-bold px-2.5 py-1 rounded-full bg-white border border-amber-300 text-amber-800">${winScore}점 선취</span>
            ${mode === 'ai' ? `
              <select id="volleyGoalSelect" class="text-xs font-bold bg-white border border-amber-300 rounded-xl px-2 py-1 text-stone-700 cursor-pointer">
                <option value="5">5점 판</option>
                <option value="10">10점 판</option>
                <option value="15" selected>15점 판</option>
              </select>
            ` : ''}
          </div>
        </div>

        <!-- 배구 코트 캔버스 -->
        <div class="volley-court-wrap">
          <canvas id="volleyCanvas" width="${W}" height="${H}"></canvas>
          <!-- 종료 오버레이 -->
          <div id="volleyOverlay" class="hidden absolute inset-0 bg-stone-900/55 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center">
            <div class="bg-white border-2 border-amber-400 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-3">
              <div class="text-4xl" id="volleyOverlayEmoji">🏆</div>
              <h3 id="volleyOverlayTitle" class="text-2xl font-black text-stone-900 font-cute"></h3>
              <p id="volleyOverlaySub" class="text-xs sm:text-sm text-stone-600"></p>
              <button type="button" id="btnVolleyOverlayRematch" class="capy-btn w-full py-2.5 text-sm font-bold bg-amber-400 hover:bg-amber-300 text-stone-900">
                🔄 ${mode === 'ai' ? '다시 한 판!' : '재대결 신청'}
              </button>
            </div>
          </div>
        </div>

        <!-- 키보드 & 모바일 터치 조작 컨트롤 -->
        <div class="w-full max-w-[820px] flex flex-col sm:flex-row items-center justify-between gap-3">
          <!-- 모바일/마우스용 터치 패드 -->
          <div class="flex items-center justify-between w-full sm:w-auto gap-2">
            <div class="flex items-center gap-2">
              <button type="button" data-pad="left" class="touch-pad-btn capy-btn w-14 h-12 bg-white text-lg font-black text-stone-800">◀</button>
              <button type="button" data-pad="right" class="touch-pad-btn capy-btn w-14 h-12 bg-white text-lg font-black text-stone-800">▶</button>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" data-pad="jump" class="touch-pad-btn capy-btn px-4 h-12 bg-amber-100 text-xs sm:text-sm font-extrabold text-stone-900">⬆ 점프</button>
              <button type="button" data-pad="action" class="touch-pad-btn capy-btn px-4 h-12 bg-orange-400 text-xs sm:text-sm font-extrabold text-white">🔥 스파이크/다이빙</button>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button type="button" id="btnVolleyRestart" class="capy-btn px-4 py-2 text-xs sm:text-sm font-bold bg-white hover:bg-amber-50 text-stone-800">
              🔄 ${mode === 'ai' ? '처음부터' : '재대결 신청'}
            </button>
          </div>
        </div>

        <p class="text-[11px] sm:text-xs text-stone-500 text-center">
          키보드: <strong>A / D</strong> 또는 <strong>← / →</strong> 이동 · <strong>W / ↑ / Space</strong> 점프 · <strong>Shift / Enter / S / ↓</strong> 공중 스파이크 & 지상 다이빙
        </p>
      </div>
    `;

    const canvas = container.querySelector('#volleyCanvas');
    const g = canvas.getContext('2d');
    const scoreDisplay = container.querySelector('#volleyScoreDisplay');
    const goalBadge = container.querySelector('#volleyWinGoalBadge');
    const goalSelect = container.querySelector('#volleyGoalSelect');
    const overlay = container.querySelector('#volleyOverlay');
    const overlayEmoji = container.querySelector('#volleyOverlayEmoji');
    const overlayTitle = container.querySelector('#volleyOverlayTitle');
    const overlaySub = container.querySelector('#volleyOverlaySub');
    const btnOverlayRematch = container.querySelector('#btnVolleyOverlayRematch');
    const btnRestart = container.querySelector('#btnVolleyRestart');

    setStatus('유자 공을 상대 코트 바닥에 떨어뜨리면 득점! 점프해서 스파이크를 날려보세요 🍊');

    // ==========================================================
    // AI 궤적 예측 & 난이도별 조종 (하 / 중 / 상)
    // ==========================================================
    function predictBallLanding(ball, targetY) {
      let bx = ball.x;
      let by = ball.y;
      let vx = ball.vx;
      let vy = ball.vy;
      const step = 1 / 60;
      for (let i = 0; i < 220; i++) {
        vy += BALL_GRAVITY * step;
        bx += vx * step;
        by += vy * step;
        if (bx - BALL_R < 0) {
          bx = BALL_R;
          vx = Math.abs(vx) * 0.92;
        } else if (bx + BALL_R > W) {
          bx = W - BALL_R;
          vx = -Math.abs(vx) * 0.92;
        }
        if (by - BALL_R < 0) {
          by = BALL_R;
          vy = Math.abs(vy) * 0.85;
        }
        // 네트 좌/우 반사 단순 예측
        if (by + BALL_R > NET_TOP_Y && Math.abs(bx - NET_X) < NET_W / 2 + BALL_R) {
          if (bx < NET_X) {
            bx = NET_X - NET_W / 2 - BALL_R;
            vx = -Math.abs(vx) * 0.8;
          } else {
            bx = NET_X + NET_W / 2 + BALL_R;
            vx = Math.abs(vx) * 0.8;
          }
        }
        if (by >= targetY && vy > 0) {
          return { x: bx, t: i * step };
        }
      }
      return { x: bx, t: 3.5 };
    }

    function computeAIInput(dt) {
      const inp = { left: false, right: false, jump: false, action: false };
      const me = sim.p2;
      const ball = sim.ball;

      aiDecisionTimer -= dt;
      if (aiDecisionTimer <= 0) {
        aiDecisionTimer = difficulty === 'hard' ? 0.14 : difficulty === 'medium' ? 0.24 : 0.36;
        const spread = difficulty === 'hard' ? 8 : difficulty === 'medium' ? 28 : 66;
        aiNoiseOffset = (Math.random() - 0.5) * spread * 2;
      }

      const pred = predictBallLanding(ball, GROUND_Y - CAPY_R - 22);
      const ballOnMySide = pred.x > NET_X - 10 || ball.x > NET_X - 25;

      let targetX = W - 185; // 기본 수비 위치
      if (ballOnMySide) {
        // 상 난이도는 네트 쪽으로 각도 만들어 넘기기 위해 공보다 살짝 오른쪽에 서기
        const offset = difficulty === 'hard' ? 18 : difficulty === 'medium' ? 10 : 0;
        targetX = clamp(pred.x + offset + aiNoiseOffset, NET_X + NET_W / 2 + CAPY_R + 6, W - CAPY_R - 8);
      } else {
        targetX = difficulty === 'hard' ? W - 195 : W - 170;
      }

      const deadzone = difficulty === 'hard' ? 8 : difficulty === 'medium' ? 14 : 22;
      if (me.x < targetX - deadzone) inp.right = true;
      else if (me.x > targetX + deadzone) inp.left = true;

      // 점프 & 스파이크 판단
      const dx = ball.x - me.x;
      const dy = ball.y - me.y;
      const dist = Math.hypot(dx, dy);
      const onGround = me.y >= GROUND_Y - CAPY_R - 1;

      if (ballOnMySide && onGround) {
        const shouldJumpNear =
          Math.abs(dx) < (difficulty === 'hard' ? 62 : 52) &&
          ball.y > 165 &&
          ball.y < 360 &&
          ball.vy > -180;

        if (shouldJumpNear) {
          const jumpChance = difficulty === 'hard' ? 0.96 : difficulty === 'medium' ? 0.8 : 0.45;
          if (Math.random() < jumpChance) {
            inp.jump = true;
          }
        }

        // 급한 공 다이빙 리시브 (중/상)
        if (
          difficulty !== 'easy' &&
          ball.y > 350 &&
          ball.vy > 120 &&
          Math.abs(dx) > 78 &&
          Math.abs(dx) < 175 &&
          me.diveCooldown <= 0
        ) {
          if (difficulty === 'hard' || Math.random() < 0.45) {
            inp.action = true;
            inp.left = dx < 0;
            inp.right = dx > 0;
          }
        }
      }

      // 공중 스파이크 타이밍
      if (!onGround && dist < CAPY_R + BALL_R + 24 && ball.x > NET_X + 10) {
        const spikeChance = difficulty === 'hard' ? 0.9 : difficulty === 'medium' ? 0.45 : 0.1;
        if (Math.random() < spikeChance) {
          inp.action = true;
          inp.left = true; // 왼쪽(상대 코트)으로 스파이크!
        }
      }

      return inp;
    }

    // ==========================================================
    // 물리 시뮬레이션 (60fps 고정 타임스텝)
    // ==========================================================
    function updatePlayer(p, inp, isLeft, dt, speedScale = 1) {
      const minX = isLeft ? CAPY_R + 4 : NET_X + NET_W / 2 + CAPY_R + 4;
      const maxX = isLeft ? NET_X - NET_W / 2 - CAPY_R - 4 : W - CAPY_R - 4;
      const onGround = p.y >= GROUND_Y - CAPY_R - 0.5;

      if (p.diveCooldown > 0) p.diveCooldown -= dt;
      if (p.spikeAnim > 0) p.spikeAnim -= dt;
      if (p.squash > 0) p.squash = Math.max(0, p.squash - dt * 5);

      if (p.diving > 0) {
        p.diving -= dt;
        p.vx = p.diveDir * DIVE_SPEED * (0.45 + 0.55 * (p.diving / 0.28));
      } else {
        let dir = 0;
        if (inp.left) dir -= 1;
        if (inp.right) dir += 1;
        p.vx = dir * MOVE_SPEED * speedScale;
        if (dir !== 0) p.facing = dir;

        // 지상 점프
        if (inp.jump && onGround) {
          p.vy = JUMP_VEL;
          p.squash = 0.7;
          Sound.jump();
        }

        // 지상 다이빙 (이동 키 + 액션 키)
        if (inp.action && onGround && dir !== 0 && p.diveCooldown <= 0) {
          p.diving = 0.28;
          p.diveDir = dir;
          p.diveCooldown = 0.72;
          p.vy = -210;
          Sound.jump();
        }
      }

      p.vy += GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.y >= GROUND_Y - CAPY_R) {
        if (p.vy > 220) p.squash = 0.55;
        p.y = GROUND_Y - CAPY_R;
        p.vy = 0;
      }

      p.x = clamp(p.x, minX, maxX);
    }

    function collidePlayerBall(p, inp, isLeft) {
      const ball = sim.ball;
      const dx = ball.x - p.x;
      const dy = ball.y - (p.y - 4); // 머리가 살짝 위쪽 중심
      const dist = Math.hypot(dx, dy);
      const minDist = CAPY_R + BALL_R;
      const onGround = p.y >= GROUND_Y - CAPY_R - 2;

      if (dist < minDist && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;

        // 겹침 해소
        ball.x = p.x + nx * (minDist + 1);
        ball.y = (p.y - 4) + ny * (minDist + 1);

        // 공중 스파이크 판정!
        const wantsSpike = !onGround && inp.action;
        if (wantsSpike) {
          const forwardDir = isLeft ? 1 : -1;
          let spikeVx = forwardDir * 640;
          let spikeVy = -140;

          if (inp.left && !isLeft) spikeVx = -720;
          if (inp.right && isLeft) spikeVx = 720;
          if (inp.jump) {
            spikeVy = -320; // 높은 드라이브 스파이크
          } else {
            spikeVy = 155; // 날카로운 대각 내리꽂기!
          }

          ball.vx = spikeVx;
          ball.vy = spikeVy;
          ball.spin = forwardDir * 18;
          ball.spiked = true;
          ball.lastTouch = isLeft ? 'left' : 'right';
          p.spikeAnim = 0.25;
          sim.hitFlash = 0.14;
          Sound.spike();
        } else {
          // 피카츄 배구식 각도 반사: 닿은 각도(nx, ny) + 플레이어 점프/이동 속도 반영
          const basePower = onGround ? 545 : 625;
          let newVx = nx * basePower + p.vx * 0.42;
          let newVy = ny * basePower + p.vy * 0.26;

          // 공이 아래로 깔리지 않고 위쪽으로 경쾌하게 뜨도록 보정
          if (newVy > -260) {
            newVy = Math.min(newVy, -360);
          }
          // 옆면/머리 중앙에 닿았을 때 자연스러운 포물선
          const speed = Math.hypot(newVx, newVy);
          if (speed > MAX_BALL_SPEED) {
            const s = MAX_BALL_SPEED / speed;
            newVx *= s;
            newVy *= s;
          }

          ball.vx = newVx;
          ball.vy = newVy;
          ball.spin = clamp(newVx * 0.025, -14, 14);
          ball.spiked = false;
          ball.lastTouch = isLeft ? 'left' : 'right';
          p.squash = 0.45;
          Sound.bounce();
        }
      }
    }

    function updateBall(dt) {
      const b = sim.ball;
      b.vy += BALL_GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.spin * dt;

      // 스파이크 잔상
      if (b.spiked) {
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 9) b.trail.shift();
      } else if (b.trail.length > 0) {
        b.trail.shift();
      }

      // 좌우 벽 반사
      if (b.x - BALL_R < 0) {
        b.x = BALL_R;
        b.vx = Math.abs(b.vx) * 0.92;
        Sound.bounce();
      } else if (b.x + BALL_R > W) {
        b.x = W - BALL_R;
        b.vx = -Math.abs(b.vx) * 0.92;
        Sound.bounce();
      }

      // 천장 반사
      if (b.y - BALL_R < 0) {
        b.y = BALL_R;
        b.vy = Math.abs(b.vy) * 0.85;
      }

      // 네트 충돌 (둥근 상단 캡 + 좌우 기둥)
      const netLeft = NET_X - NET_W / 2;
      const netRight = NET_X + NET_W / 2;
      const closestX = clamp(b.x, netLeft, netRight);
      const closestY = clamp(b.y, NET_TOP_Y, GROUND_Y);
      const ndx = b.x - closestX;
      const ndy = b.y - closestY;
      const ndist = Math.hypot(ndx, ndy);

      if (ndist < BALL_R && ndist > 0.0001) {
        const nx = ndx / ndist;
        const ny = ndy / ndist;
        b.x = closestX + nx * (BALL_R + 0.5);
        b.y = closestY + ny * (BALL_R + 0.5);

        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) {
          b.vx = (b.vx - 2 * dot * nx) * 0.86;
          b.vy = (b.vy - 2 * dot * ny) * 0.86;
          if (ny < -0.5 && b.vy > -180) {
            b.vy = -240; // 네트 꼭대기에 얹히지 않도록 살짝 튕김
          }
          b.spiked = false;
          Sound.bounce();
        }
      }

      // 바닥 착지 → 득점!
      if (b.y + BALL_R >= GROUND_Y) {
        b.y = GROUND_Y - BALL_R;
        b.vy = -Math.abs(b.vy) * 0.45;
        b.vx *= 0.6;
        b.spiked = false;

        const leftLost = b.x < NET_X;
        if (leftLost) {
          sim.scoreR += 1;
          sim.lastScorer = 'right';
          sim.serveSide = 'right';
        } else {
          sim.scoreL += 1;
          sim.lastScorer = 'left';
          sim.serveSide = 'left';
        }
        sim.impactX = b.x;
        Sound.score();

        if (sim.scoreL >= winScore || sim.scoreR >= winScore) {
          sim.phase = 'gameover';
          sim.winner = sim.scoreL >= winScore ? 'left' : 'right';
          showGameOverOverlay();
        } else {
          sim.phase = 'point';
          sim.phaseTimer = 1.05;
        }
        updateScoreUI();
      }
    }

    function resetRally(serveSide) {
      sim.phase = 'playing';
      sim.p1.x = 185;
      sim.p1.y = GROUND_Y - CAPY_R;
      sim.p1.vx = 0;
      sim.p1.vy = 0;
      sim.p1.diving = 0;
      sim.p1.facing = 1;

      sim.p2.x = W - 185;
      sim.p2.y = GROUND_Y - CAPY_R;
      sim.p2.vx = 0;
      sim.p2.vy = 0;
      sim.p2.diving = 0;
      sim.p2.facing = -1;

      sim.ball.x = serveSide === 'left' ? 185 : W - 185;
      sim.ball.y = 140;
      sim.ball.vx = 0;
      sim.ball.vy = 0;
      sim.ball.spin = 0;
      sim.ball.spiked = false;
      sim.ball.trail = [];
    }

    function stepSimulation(dt) {
      if (sim.hitFlash > 0) sim.hitFlash = Math.max(0, sim.hitFlash - dt);

      if (sim.phase === 'point') {
        sim.phaseTimer -= dt;
        // 공이 바닥에서 살짝 통통 튀는 연출
        sim.ball.vy += BALL_GRAVITY * dt * 0.5;
        sim.ball.x = clamp(sim.ball.x + sim.ball.vx * dt * 0.4, BALL_R, W - BALL_R);
        sim.ball.y = Math.min(GROUND_Y - BALL_R, sim.ball.y + sim.ball.vy * dt * 0.4);
        if (sim.phaseTimer <= 0) {
          resetRally(sim.serveSide);
        }
        return;
      }

      if (sim.phase !== 'playing') return;

      const p1Input = localInput;
      let p2Input;
      let p2SpeedScale = 1;

      if (mode === 'ai') {
        p2Input = computeAIInput(dt);
        p2SpeedScale = difficulty === 'hard' ? 1.0 : difficulty === 'medium' ? 0.86 : 0.64;
      } else {
        p2Input = remoteInput;
      }

      updatePlayer(sim.p1, p1Input, true, dt, 1);
      updatePlayer(sim.p2, p2Input, false, dt, p2SpeedScale);

      collidePlayerBall(sim.p1, p1Input, true);
      collidePlayerBall(sim.p2, p2Input, false);
      updateBall(dt);
    }

    // ==========================================================
    // 캔버스 드로잉 (따뜻한 유자 해변 + 귀여운 카피바라 2마리)
    // ==========================================================
    function drawScene(s, nowMs) {
      // 1. 하늘 그라데이션
      const sky = g.createLinearGradient(0, 0, 0, GROUND_Y);
      sky.addColorStop(0, '#bae6fd');
      sky.addColorStop(0.65, '#e0f2fe');
      sky.addColorStop(1, '#fef3c7');
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);

      // 태양 (따뜻한 햇살)
      g.save();
      g.beginPath();
      g.arc(690, 76, 34, 0, Math.PI * 2);
      g.fillStyle = '#fde047';
      g.fill();
      g.beginPath();
      g.arc(690, 76, 46, 0, Math.PI * 2);
      g.fillStyle = 'rgba(253, 224, 71, 0.25)';
      g.fill();
      g.restore();

      // 둥실둥실 구름
      const cloudShift = (nowMs * 0.012) % (W + 180);
      drawCloud((cloudShift - 90), 82, 1);
      drawCloud(((cloudShift + 380) % (W + 180)) - 90, 126, 0.78);

      // 멀리 보이는 바다 수평선
      g.fillStyle = '#7dd3fc';
      g.fillRect(0, GROUND_Y - 38, W, 38);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      for (let wx = 20; wx < W; wx += 95) {
        g.fillRect(wx + Math.sin(nowMs * 0.002 + wx) * 8, GROUND_Y - 24, 42, 4);
      }

      // 따뜻한 모래사장 바닥
      const sand = g.createLinearGradient(0, GROUND_Y, 0, H);
      sand.addColorStop(0, '#fcd34d');
      sand.addColorStop(0.25, '#f5c77e');
      sand.addColorStop(1, '#e6ae65');
      g.fillStyle = sand;
      g.fillRect(0, GROUND_Y, W, H - GROUND_Y);

      // 코트 경계선
      g.strokeStyle = '#9a5b32';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, GROUND_Y);
      g.lineTo(W, GROUND_Y);
      g.stroke();

      // 중앙 네트 기둥 & 그물
      const netLeft = NET_X - NET_W / 2;
      g.fillStyle = '#fffdf9';
      g.fillRect(netLeft, NET_TOP_Y, NET_W, GROUND_Y - NET_TOP_Y);
      g.strokeStyle = '#5c4033';
      g.lineWidth = 2.5;
      g.strokeRect(netLeft, NET_TOP_Y, NET_W, GROUND_Y - NET_TOP_Y);

      // 네트 격자 무늬
      g.strokeStyle = '#d6c3ae';
      g.lineWidth = 1.4;
      for (let ny = NET_TOP_Y + 14; ny < GROUND_Y; ny += 16) {
        g.beginPath();
        g.moveTo(netLeft + 2, ny);
        g.lineTo(netLeft + NET_W - 2, ny);
        g.stroke();
      }
      // 네트 꼭대기 유자 캡
      g.beginPath();
      g.arc(NET_X, NET_TOP_Y, NET_W / 2 + 2, 0, Math.PI * 2);
      g.fillStyle = '#f97316';
      g.fill();
      g.strokeStyle = '#5c4033';
      g.lineWidth = 2.2;
      g.stroke();

      // 그림자 (플레이어 2명 + 공)
      drawShadow(s.p1.x, GROUND_Y + 4, 34 * (1 - (GROUND_Y - CAPY_R - s.p1.y) / 600));
      drawShadow(s.p2.x, GROUND_Y + 4, 34 * (1 - (GROUND_Y - CAPY_R - s.p2.y) / 600));
      const ballHeightRatio = clamp(1 - (GROUND_Y - s.ball.y) / 480, 0.35, 1);
      drawShadow(s.ball.x, GROUND_Y + 4, 24 * ballHeightRatio);

      // 카피바라 1 (왼쪽 - 유자 카피바라) & 카피바라 2 (오른쪽 - 새싹 크림 카피바라)
      drawCapybara(s.p1, true, s.phase === 'point' && s.lastScorer === 'left');
      drawCapybara(s.p2, false, s.phase === 'point' && s.lastScorer === 'right');

      // 유자 비치볼 + 스파이크 불꽃 잔상
      drawYuzuBall(s.ball);

      // 득점 임팩트 이펙트
      if (s.phase === 'point') {
        g.save();
        g.strokeStyle = '#f97316';
        g.lineWidth = 4;
        g.beginPath();
        g.ellipse(s.impactX, GROUND_Y + 2, 34, 9, 0, 0, Math.PI * 2);
        g.stroke();

        g.font = '900 34px "Gowun Dodum", "Noto Sans KR", sans-serif';
        g.textAlign = 'center';
        g.fillStyle = '#ffffff';
        g.strokeStyle = '#5c4033';
        g.lineWidth = 6;
        const label = s.lastScorer === 'left' ? '🍊 왼쪽 득점!' : '🌿 오른쪽 득점!';
        g.strokeText(label, W / 2, 165);
        g.fillText(label, W / 2, 165);
        g.restore();
      }

      // 스파이크 히트 플래시
      if (s.hitFlash > 0) {
        g.fillStyle = `rgba(255, 237, 213, ${s.hitFlash * 2.2})`;
        g.fillRect(0, 0, W, H);
      }
    }

    function drawCloud(x, y, scale) {
      g.save();
      g.translate(x, y);
      g.scale(scale, scale);
      g.fillStyle = 'rgba(255, 255, 255, 0.85)';
      g.beginPath();
      g.arc(0, 0, 22, 0, Math.PI * 2);
      g.arc(24, -6, 26, 0, Math.PI * 2);
      g.arc(50, 0, 20, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    function drawShadow(x, y, rx) {
      g.save();
      g.beginPath();
      g.ellipse(x, y, Math.max(8, rx), 6, 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(92, 64, 51, 0.22)';
      g.fill();
      g.restore();
    }

    function drawCapybara(p, isLeft, happy) {
      g.save();
      g.translate(p.x, p.y);

      // 다이빙 시 기울임, 점프/착지 스쿼시
      const tilt = p.diving > 0 ? p.diveDir * 0.42 : (p.vx * 0.00025);
      g.rotate(tilt);

      const sx = 1 + p.squash * 0.16;
      const sy = 1 - p.squash * 0.14;
      g.scale(sx, sy);

      const furMain = isLeft ? '#c88a55' : '#e0b384';
      const furDark = isLeft ? '#9a5b32' : '#b58352';
      const dir = isLeft ? 1 : -1;

      // 귀
      g.fillStyle = furDark;
      g.strokeStyle = '#4a2c18';
      g.lineWidth = 2.6;
      g.beginPath();
      g.ellipse(-18 * dir, -24, 7, 9, -0.2 * dir, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      // 통통한 몸통 + 얼굴 (원형에 가까운 둥근 사각형)
      g.fillStyle = furMain;
      g.beginPath();
      g.roundRect(-34, -31, 68, 62, 26);
      g.fill();
      g.stroke();

      // 귀여운 작은 발
      g.fillStyle = furDark;
      g.beginPath();
      g.ellipse(-15, 31, 9, 5.5, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.ellipse(15, 31, 9, 5.5, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      // 스파이크 오라
      if (p.spikeAnim > 0) {
        g.save();
        g.strokeStyle = '#f97316';
        g.lineWidth = 3.5;
        g.beginPath();
        g.arc(0, 0, 42, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }

      // 주둥이 / 코
      g.fillStyle = furDark;
      g.beginPath();
      g.ellipse(22 * dir, -2, 10, 7.5, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#4a2c18';
      g.lineWidth = 2;
      g.stroke();

      // 입
      g.beginPath();
      g.moveTo(18 * dir, 4);
      g.quadraticCurveTo(22 * dir, 9, 26 * dir, 4);
      g.stroke();

      // 눈 (득점 시 웃는 눈 ^_^, 평소엔 평온한 카피바라 눈)
      g.strokeStyle = '#3b2110';
      g.fillStyle = '#3b2110';
      g.lineWidth = 2.5;
      if (happy) {
        g.beginPath();
        g.arc(7 * dir, -10, 4.5, Math.PI, 0);
        g.stroke();
      } else {
        g.beginPath();
        g.ellipse(7 * dir, -10, 3.2, 3.6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(6 * dir, -11.5, 1.1, 0, Math.PI * 2);
        g.fill();
      }

      // 볼터치
      g.fillStyle = 'rgba(244, 151, 142, 0.78)';
      g.beginPath();
      g.ellipse(0, -2, 6, 3.6, 0, 0, Math.PI * 2);
      g.fill();

      // 머리 위 소품 (왼쪽 = 유자 🍊, 오른쪽 = 새싹 🌿)
      if (isLeft) {
        g.fillStyle = '#f97316';
        g.strokeStyle = '#4a2c18';
        g.lineWidth = 2.3;
        g.beginPath();
        g.arc(-2, -39, 10, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.fillStyle = '#22c55e';
        g.beginPath();
        g.ellipse(5, -49, 6, 3, -0.35, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else {
        g.strokeStyle = '#4a2c18';
        g.lineWidth = 2.3;
        g.beginPath();
        g.moveTo(0, -31);
        g.quadraticCurveTo(2, -42, 0, -45);
        g.stroke();
        g.fillStyle = '#22c55e';
        g.beginPath();
        g.ellipse(-7, -45, 8, 4.5, 0.35, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.beginPath();
        g.ellipse(7, -45, 8, 4.5, -0.35, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }

      g.restore();
    }

    function drawYuzuBall(b) {
      // 스파이크 불꽃 궤적
      if (b.trail && b.trail.length > 1) {
        for (let i = 0; i < b.trail.length; i++) {
          const pt = b.trail[i];
          const alpha = ((i + 1) / b.trail.length) * 0.45;
          const r = BALL_R * (0.45 + 0.5 * ((i + 1) / b.trail.length));
          g.beginPath();
          g.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          g.fillStyle = `rgba(249, 115, 22, ${alpha})`;
          g.fill();
        }
      }

      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.angle);

      // 비치볼 유자 몸체
      const grad = g.createRadialGradient(-7, -7, 3, 0, 0, BALL_R);
      grad.addColorStop(0, '#fde047');
      grad.addColorStop(0.55, '#fb923c');
      grad.addColorStop(1, '#ea580c');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, BALL_R, 0, Math.PI * 2);
      g.fill();

      // 비치볼 곡선 줄무늬
      g.strokeStyle = 'rgba(255, 251, 235, 0.85)';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, BALL_R - 1, -0.6, 0.6);
      g.stroke();
      g.beginPath();
      g.moveTo(-BALL_R + 2, 0);
      g.quadraticCurveTo(0, -14, BALL_R - 2, 0);
      g.stroke();
      g.beginPath();
      g.moveTo(-BALL_R + 2, 0);
      g.quadraticCurveTo(0, 14, BALL_R - 2, 0);
      g.stroke();

      // 테두리
      g.strokeStyle = '#5c4033';
      g.lineWidth = 2.6;
      g.beginPath();
      g.arc(0, 0, BALL_R, 0, Math.PI * 2);
      g.stroke();

      // 유자 꼭지 포인트
      g.fillStyle = '#22c55e';
      g.beginPath();
      g.arc(0, -BALL_R + 5, 3.5, 0, Math.PI * 2);
      g.fill();

      g.restore();
    }

    function updateScoreUI() {
      scoreDisplay.textContent = `${sim.scoreL} : ${sim.scoreR}`;
      goalBadge.textContent = `${winScore}점 선취`;
    }

    function showGameOverOverlay() {
      const mySide = isHost ? 'left' : 'right';
      const iWon = sim.winner === mySide;
      overlay.classList.remove('hidden');
      overlayEmoji.textContent = iWon ? '🏆' : '🍊';
      overlayTitle.textContent = iWon ? '승리했습니다! 배구왕 카피바라!' : '아쉬운 패배! 다시 도전해 봐요!';
      overlaySub.textContent = `최종 스코어 ${sim.scoreL} : ${sim.scoreR}`;
      setStatus(overlayTitle.textContent);
      if (iWon) Sound.win();
      else Sound.lose();
    }

    function restartMatch() {
      sim = makeInitialState('left');
      renderState = JSON.parse(JSON.stringify(sim));
      rematchByMe = false;
      rematchByOpp = false;
      overlay.classList.add('hidden');
      btnRestart.textContent = mode === 'ai' ? '🔄 처음부터' : '🔄 재대결 신청';
      btnOverlayRematch.textContent = mode === 'ai' ? '🔄 다시 한 판!' : '🔄 재대결 신청';
      btnRestart.disabled = false;
      btnOverlayRematch.disabled = false;
      updateScoreUI();
      setStatus('새 세트가 시작되었습니다! 🍊');
    }

    // ==========================================================
    // 메인 게임 루프
    // ==========================================================
    function tick(now) {
      if (destroyed) return;
      const dt = Math.min((now - lastTime) / 1000, 0.033);
      lastTime = now;

      if (mode === 'ai' || isHost) {
        stepSimulation(dt);
        renderState = sim;

        // 호스트 → 게스트 상태 동기화 (~28Hz)
        if (mode === 'multiplayer' && now - lastSyncSent >= (window.CAPY_CONFIG.realtimeSyncIntervalMs || 36)) {
          lastSyncSent = now;
          sendRealtimeState({
            phase: sim.phase,
            lastScorer: sim.lastScorer,
            winner: sim.winner,
            scoreL: sim.scoreL,
            scoreR: sim.scoreR,
            hitFlash: sim.hitFlash,
            impactX: sim.impactX,
            p1: { x: Math.round(sim.p1.x), y: Math.round(sim.p1.y), vx: Math.round(sim.p1.vx), facing: sim.p1.facing, diving: sim.p1.diving, diveDir: sim.p1.diveDir, spikeAnim: sim.p1.spikeAnim, squash: sim.p1.squash },
            p2: { x: Math.round(sim.p2.x), y: Math.round(sim.p2.y), vx: Math.round(sim.p2.vx), facing: sim.p2.facing, diving: sim.p2.diving, diveDir: sim.p2.diveDir, spikeAnim: sim.p2.spikeAnim, squash: sim.p2.squash },
            ball: { x: Math.round(sim.ball.x), y: Math.round(sim.ball.y), angle: Number(sim.ball.angle.toFixed(2)), spiked: sim.ball.spiked }
          });
        }
      } else {
        // 게스트: 호스트 상태(sim)를 향해 부드럽게 보간
        const t = Math.min(1, dt * 22);
        renderState.p1.x = lerp(renderState.p1.x, sim.p1.x, t);
        renderState.p1.y = lerp(renderState.p1.y, sim.p1.y, t);
        renderState.p1.vx = sim.p1.vx;
        renderState.p1.facing = sim.p1.facing;
        renderState.p1.diving = sim.p1.diving;
        renderState.p1.diveDir = sim.p1.diveDir;
        renderState.p1.spikeAnim = sim.p1.spikeAnim;
        renderState.p1.squash = sim.p1.squash;

        renderState.p2.x = lerp(renderState.p2.x, sim.p2.x, t);
        renderState.p2.y = lerp(renderState.p2.y, sim.p2.y, t);
        renderState.p2.vx = sim.p2.vx;
        renderState.p2.facing = sim.p2.facing;
        renderState.p2.diving = sim.p2.diving;
        renderState.p2.diveDir = sim.p2.diveDir;
        renderState.p2.spikeAnim = sim.p2.spikeAnim;
        renderState.p2.squash = sim.p2.squash;

        renderState.ball.x = lerp(renderState.ball.x, sim.ball.x, t);
        renderState.ball.y = lerp(renderState.ball.y, sim.ball.y, t);
        renderState.ball.angle = sim.ball.angle;
        renderState.ball.spiked = sim.ball.spiked;
        if (renderState.ball.spiked) {
          renderState.ball.trail.push({ x: renderState.ball.x, y: renderState.ball.y });
          if (renderState.ball.trail.length > 8) renderState.ball.trail.shift();
        } else {
          renderState.ball.trail = [];
        }
        renderState.phase = sim.phase;
        renderState.lastScorer = sim.lastScorer;
        renderState.impactX = sim.impactX;
        renderState.hitFlash = sim.hitFlash;
      }

      drawScene(renderState, now);
      rafId = requestAnimationFrame(tick);
    }

    // ==========================================================
    // 키보드 & 터치 입력 처리
    // ==========================================================
    function pushGuestInputIfChanged() {
      if (mode !== 'multiplayer' || isHost) return;
      const key = `${localInput.left ? 1 : 0}${localInput.right ? 1 : 0}${localInput.jump ? 1 : 0}${localInput.action ? 1 : 0}`;
      if (key !== lastSentInputKey) {
        lastSentInputKey = key;
        sendRealtimeInput({ ...localInput });
      }
    }

    function setKeyFlag(code, down) {
      let handled = true;
      if (code === 'ArrowLeft' || code === 'KeyA') localInput.left = down;
      else if (code === 'ArrowRight' || code === 'KeyD') localInput.right = down;
      else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') localInput.jump = down;
      else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Enter' || code === 'ArrowDown' || code === 'KeyS' || code === 'KeyJ') {
        localInput.action = down;
      } else {
        handled = false;
      }
      if (handled) pushGuestInputIfChanged();
      return handled;
    }

    const onKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (setKeyFlag(e.code, true)) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e) => {
      setKeyFlag(e.code, false);
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);

    // 터치/마우스 온스크린 패드
    const padCleanups = [];
    container.querySelectorAll('[data-pad]').forEach((btn) => {
      const action = btn.getAttribute('data-pad');
      const down = (e) => {
        e.preventDefault();
        localInput[action] = true;
        btn.classList.add('active');
        pushGuestInputIfChanged();
      };
      const up = (e) => {
        e.preventDefault();
        localInput[action] = false;
        btn.classList.remove('active');
        pushGuestInputIfChanged();
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointerleave', up);
      btn.addEventListener('pointercancel', up);
      padCleanups.push(() => {
        btn.removeEventListener('pointerdown', down);
        btn.removeEventListener('pointerup', up);
        btn.removeEventListener('pointerleave', up);
        btn.removeEventListener('pointercancel', up);
      });
    });

    if (goalSelect) {
      goalSelect.addEventListener('change', () => {
        winScore = Number(goalSelect.value) || 15;
        restartMatch();
      });
    }

    function handleRematchClick() {
      if (mode === 'ai') {
        restartMatch();
        return;
      }
      if (rematchByOpp) {
        sendEvent({ kind: 'volley_rematch_acc' });
        restartMatch();
      } else if (!rematchByMe) {
        rematchByMe = true;
        btnRestart.textContent = '⏳ 수락 대기중...';
        btnOverlayRematch.textContent = '⏳ 수락 대기중...';
        btnRestart.disabled = true;
        btnOverlayRematch.disabled = true;
        sendEvent({ kind: 'volley_rematch_req' });
        showToast('🔄 상대방에게 재대결을 신청했습니다!');
      }
    }

    btnRestart.addEventListener('click', handleRematchClick);
    btnOverlayRematch.addEventListener('click', handleRematchClick);

    updateScoreUI();
    rafId = requestAnimationFrame(tick);

    return {
      onRealtimeState(st) {
        if (isHost || !st) return;
        const prevPhase = sim.phase;
        const prevL = sim.scoreL;
        const prevR = sim.scoreR;

        sim.phase = st.phase;
        sim.lastScorer = st.lastScorer;
        sim.winner = st.winner;
        sim.scoreL = st.scoreL;
        sim.scoreR = st.scoreR;
        sim.hitFlash = st.hitFlash;
        sim.impactX = st.impactX;
        Object.assign(sim.p1, st.p1);
        Object.assign(sim.p2, st.p2);
        Object.assign(sim.ball, st.ball);

        if (sim.scoreL !== prevL || sim.scoreR !== prevR) {
          updateScoreUI();
          Sound.score();
        }
        if (sim.phase === 'gameover' && prevPhase !== 'gameover') {
          showGameOverOverlay();
        } else if (sim.phase === 'playing' && prevPhase === 'gameover') {
          overlay.classList.add('hidden');
        }
      },
      onRealtimeInput(inp) {
        if (!isHost || !inp) return;
        remoteInput.left = !!inp.left;
        remoteInput.right = !!inp.right;
        remoteInput.jump = !!inp.jump;
        remoteInput.action = !!inp.action;
      },
      onMessage(msg) {
        if (msg.kind === 'volley_rematch_req') {
          rematchByOpp = true;
          btnRestart.textContent = '✅ 재대결 수락';
          btnOverlayRematch.textContent = '✅ 재대결 수락하기';
          btnRestart.disabled = false;
          btnOverlayRematch.disabled = false;
          Sound.notify();
          showToast('🔄 상대방이 재대결을 신청했어요!');
        } else if (msg.kind === 'volley_rematch_acc') {
          restartMatch();
          Sound.notify();
        }
      },
      onOpponentLeave() {
        if (sim.phase !== 'gameover') {
          sim.phase = 'gameover';
          sim.winner = isHost ? 'left' : 'right';
          overlay.classList.remove('hidden');
          overlayEmoji.textContent = '🍊';
          overlayTitle.textContent = '상대방이 나갔습니다';
          overlaySub.textContent = '대기실로 돌아가 새로운 상대를 만나보세요!';
        }
      },
      destroy() {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        padCleanups.forEach((fn) => fn());
      }
    };
  }

  // CapyHub 레지스트리에 카피바라 배구 등록
  window.CapyHub.registerGame({
    id: 'volleyball',
    title: '카피바라 배구',
    tag: '실시간 액션 · 피카츄 배구 룰',
    description: '피카츄 배구 룰 그대로! 카피바라 몸 각도에 맞춰 유자 공을 튕기고 점프 스파이크와 다이빙으로 15점을 먼저 따내세요!',
    controlsHint: '이동: A/D 또는 ←/→ · 점프: W/↑/Space · 스파이크/다이빙: Shift/Enter/S/↓ (모바일 터치 버튼 지원)',
    badgeColor: 'bg-orange-100 text-orange-800 border border-orange-300',
    syncMode: 'realtime',
    aiLabels: {
      easy: { label: '하', desc: '느긋한 해변 AI' },
      medium: { label: '중', desc: '활발한 배구 AI' },
      hard: { label: '상', desc: '국가대표 스파이크 AI' }
    },
    iconSvg: `
      <svg viewBox="0 0 64 64" class="w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <rect width="64" height="64" fill="#bae6fd"/>
        <rect y="48" width="64" height="16" fill="#fcd34d"/>
        <rect x="30" y="34" width="4" height="22" fill="#fffdf9" stroke="#5c4033" stroke-width="1.5"/>
        <circle cx="44" cy="18" r="10" fill="#fb923c" stroke="#5c4033" stroke-width="2.2"/>
        <path d="M35 18 Q44 12 53 18" fill="none" stroke="#fffbeb" stroke-width="1.8"/>
        <rect x="7" y="31" width="20" height="19" rx="8" fill="#c88a55" stroke="#4a2c18" stroke-width="2"/>
        <circle cx="17" cy="27" r="4" fill="#f97316" stroke="#4a2c18" stroke-width="1.5"/>
        <circle cx="21" cy="39" r="1.4" fill="#3b2110"/>
      </svg>
    `,
    mount: mountVolleyball
  });
})();
