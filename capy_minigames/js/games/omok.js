/**
 * ============================================================
 * 미니게임 1: 카피바라 오목 (15x15 Gomoku)
 * ============================================================
 * - AI 대전: 난이도 하 / 중 / 상 (알파-베타 가지치기 + 위협 패턴 평가)
 * - 온라인/로컬 멀티플레이: 턴 동기화, 재대결(선/후공 교대), 항복 처리
 */

(function () {
  const SIZE = 15;
  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;
  const DIRS = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1]
  ];

  // ==========================================================
  // 오목 승리 판정 & 패턴 평가 엔진
  // ==========================================================
  function checkWin(board, r, c, color) {
    for (const [dr, dc] of DIRS) {
      const line = [[r, c]];
      for (let step = 1; step < 6; step++) {
        const nr = r + dr * step;
        const nc = c + dc * step;
        if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE || board[nr][nc] !== color) break;
        line.push([nr, nc]);
      }
      for (let step = 1; step < 6; step++) {
        const nr = r - dr * step;
        const nc = c - dc * step;
        if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE || board[nr][nc] !== color) break;
        line.unshift([nr, nc]);
      }
      if (line.length >= 5) {
        return line;
      }
    }
    return null;
  }

  function evaluateCell(board, r, c, color) {
    let total = 0;
    let openThrees = 0;
    let fours = 0;

    for (const [dr, dc] of DIRS) {
      let count = 1;
      let openEnds = 0;

      // 정방향
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === color) {
        count++;
        nr += dr;
        nc += dc;
      }
      if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === EMPTY) {
        openEnds++;
      }

      // 역방향
      nr = r - dr;
      nc = c - dc;
      while (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === color) {
        count++;
        nr -= dr;
        nc -= dc;
      }
      if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === EMPTY) {
        openEnds++;
      }

      if (count >= 5) {
        total += 1000000;
      } else if (count === 4) {
        if (openEnds === 2) {
          total += 90000;
          fours++;
        } else if (openEnds === 1) {
          total += 14000;
          fours++;
        }
      } else if (count === 3) {
        if (openEnds === 2) {
          total += 8500;
          openThrees++;
        } else if (openEnds === 1) {
          total += 1100;
        }
      } else if (count === 2) {
        if (openEnds === 2) {
          total += 450;
        } else if (openEnds === 1) {
          total += 90;
        }
      } else if (count === 1 && openEnds === 2) {
        total += 18;
      }
    }

    // 포크(쌍삼, 4-3, 쌍사) 강력 가산
    if (fours >= 2) total += 65000;
    else if (fours >= 1 && openThrees >= 1) total += 55000;
    else if (openThrees >= 2) total += 26000;

    // 중앙 선호 보너스
    const centerDist = Math.abs(r - 7) + Math.abs(c - 7);
    total += Math.max(0, 14 - centerDist) * 4;

    return total;
  }

  function getCandidates(board, radius = 2) {
    const seen = new Uint8Array(SIZE * SIZE);
    const list = [];
    let hasStone = false;

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (board[r][c] !== EMPTY) {
          hasStone = true;
          for (let dr = -radius; dr <= radius; dr++) {
            for (let dc = -radius; dc <= radius; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) continue;
              if (board[nr][nc] !== EMPTY) continue;
              const idx = nr * SIZE + nc;
              if (!seen[idx]) {
                seen[idx] = 1;
                list.push([nr, nc]);
              }
            }
          }
        }
      }
    }

    if (!hasStone) {
      return [[7, 7]];
    }
    return list;
  }

  function scoreBoard(board, aiColor) {
    const oppColor = aiColor === BLACK ? WHITE : BLACK;
    const cands = getCandidates(board, 1);
    let bestAi = 0;
    let bestOpp = 0;
    let sumAi = 0;
    let sumOpp = 0;

    for (let i = 0; i < cands.length; i++) {
      const [r, c] = cands[i];
      const a = evaluateCell(board, r, c, aiColor);
      const o = evaluateCell(board, r, c, oppColor);
      if (a > bestAi) bestAi = a;
      if (o > bestOpp) bestOpp = o;
      sumAi += a;
      sumOpp += o;
    }

    return (bestAi * 1.4 + sumAi * 0.15) - (bestOpp * 1.65 + sumOpp * 0.18);
  }

  function pickAIMove(board, aiColor, difficulty) {
    const oppColor = aiColor === BLACK ? WHITE : BLACK;
    const candidates = getCandidates(board, difficulty === 'hard' ? 2 : 1);
    if (candidates.length === 0) return null;

    // 후보마다 공격 + 수비 점수 계산
    const scored = candidates.map(([r, c]) => {
      const atk = evaluateCell(board, r, c, aiColor);
      const def = evaluateCell(board, r, c, oppColor);
      return { r, c, atk, def, combined: atk * 1.12 + def * 1.05 };
    });

    // 1) 즉시 승리 수가 있으면 중/상은 무조건, 하도 85% 확률로 착수
    const winMove = scored.find((m) => m.atk >= 1000000);
    if (winMove && (difficulty !== 'easy' || Math.random() < 0.85)) {
      return [winMove.r, winMove.c];
    }

    // 2) 상대 즉시 승리 막기 (하는 72% 확률, 중/상은 100%)
    const blockWin = scored.find((m) => m.def >= 1000000);
    if (blockWin && (difficulty !== 'easy' || Math.random() < 0.72)) {
      return [blockWin.r, blockWin.c];
    }

    scored.sort((a, b) => b.combined - a.combined);

    // 난이도 하: 상위 7개 중 무작위성 있게 선택 (입문자 친화)
    if (difficulty === 'easy') {
      const topN = scored.slice(0, Math.min(7, scored.length));
      // 가중치 랜덤
      const pickIdx = Math.min(topN.length - 1, Math.floor(Math.pow(Math.random(), 1.4) * topN.length));
      return [topN[pickIdx].r, topN[pickIdx].c];
    }

    // 난이도 중: 열린4/강력 위협 즉시 대응 + 상위 휴리스틱 선택
    if (difficulty === 'medium') {
      if (scored[0].atk >= 50000 || scored[0].def >= 50000) {
        return [scored[0].r, scored[0].c];
      }
      const bestScore = scored[0].combined;
      const nearBest = scored.filter((m) => m.combined >= bestScore * 0.92).slice(0, 3);
      const chosen = nearBest[Math.floor(Math.random() * nearBest.length)];
      return [chosen.r, chosen.c];
    }

    // 난이도 상: 후보 가지치기 + 깊이 3 Alpha-Beta Minimax
    if (scored[0].atk >= 85000) {
      return [scored[0].r, scored[0].c];
    }
    const topMoves = scored.slice(0, Math.min(10, scored.length));

    function minimax(depth, alpha, beta, maximizing) {
      const curColor = maximizing ? aiColor : oppColor;
      const nxtColor = maximizing ? oppColor : aiColor;
      const cands = getCandidates(board, 1);
      if (cands.length === 0 || depth === 0) {
        return scoreBoard(board, aiColor);
      }

      const ranked = cands.map(([r, c]) => ({
        r,
        c,
        s: evaluateCell(board, r, c, curColor) * 1.15 + evaluateCell(board, r, c, nxtColor)
      }));
      ranked.sort((a, b) => b.s - a.s);
      const branch = ranked.slice(0, depth >= 2 ? 8 : 6);

      if (maximizing) {
        let maxEval = -Infinity;
        for (const m of branch) {
          board[m.r][m.c] = curColor;
          let val;
          if (checkWin(board, m.r, m.c, curColor)) {
            val = 5000000 + depth * 1000;
          } else {
            val = minimax(depth - 1, alpha, beta, false);
          }
          board[m.r][m.c] = EMPTY;
          if (val > maxEval) maxEval = val;
          if (val > alpha) alpha = val;
          if (beta <= alpha) break;
        }
        return maxEval;
      } else {
        let minEval = Infinity;
        for (const m of branch) {
          board[m.r][m.c] = curColor;
          let val;
          if (checkWin(board, m.r, m.c, curColor)) {
            val = -5000000 - depth * 1000;
          } else {
            val = minimax(depth - 1, alpha, beta, true);
          }
          board[m.r][m.c] = EMPTY;
          if (val < minEval) minEval = val;
          if (val < beta) beta = val;
          if (beta <= alpha) break;
        }
        return minEval;
      }
    }

    let bestMove = topMoves[0];
    let bestVal = -Infinity;
    for (const m of topMoves) {
      board[m.r][m.c] = aiColor;
      let val;
      if (checkWin(board, m.r, m.c, aiColor)) {
        val = 9999999;
      } else {
        val = minimax(2, -Infinity, Infinity, false);
      }
      board[m.r][m.c] = EMPTY;
      if (val > bestVal) {
        bestVal = val;
        bestMove = m;
      }
    }

    return [bestMove.r, bestMove.c];
  }

  // ==========================================================
  // 오목 마운트 (CapyHub 플러그인 계약 구현)
  // ==========================================================
  function mountOmok(ctx) {
    const { container, mode, difficulty, isHost, Sound, setStatus, showToast, sendEvent } = ctx;

    let board = createEmptyBoard();
    let history = [];
    let myColor = mode === 'ai' ? BLACK : (isHost ? BLACK : WHITE);
    let currentTurn = BLACK;
    let gameOver = false;
    let winLine = null;
    let hoverCell = null;
    let aiThinking = false;
    let aiTimer = null;
    let rematchOfferedByMe = false;
    let rematchOfferedByOpp = false;
    let roundCount = 1;

    container.innerHTML = `
      <div class="flex flex-col items-center gap-4">
        <!-- 상단 돌 색상 & 차례 안내 바 -->
        <div class="w-full max-w-[560px] flex flex-wrap items-center justify-between gap-2 bg-amber-50/90 border border-amber-200 rounded-2xl px-4 py-2.5">
          <div class="flex items-center gap-3 text-xs sm:text-sm font-bold">
            <span id="omokMyColorBadge" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-amber-300"></span>
            <span id="omokMoveCount" class="text-stone-500 font-semibold">0수</span>
          </div>
          <div id="omokTurnPill" class="text-xs sm:text-sm font-extrabold px-3 py-1 rounded-full bg-stone-900 text-white">
            흑돌 차례
          </div>
        </div>

        <!-- 15x15 오목판 -->
        <div class="omok-board-wrap">
          <canvas id="omokCanvas"></canvas>
        </div>

        <!-- 결과 배너 (종료 시 표시) -->
        <div id="omokResultBanner" class="hidden w-full max-w-[560px] bg-amber-100 border-2 border-amber-500 rounded-2xl p-4 text-center space-y-2">
          <p id="omokResultText" class="text-lg font-black text-stone-900 font-cute"></p>
          <p id="omokResultSub" class="text-xs text-stone-600"></p>
        </div>

        <!-- 하단 컨트롤 버튼 -->
        <div class="w-full max-w-[560px] flex flex-wrap items-center justify-center gap-2.5">
          ${mode === 'ai' ? `
            <button type="button" id="btnOmokUndo" class="capy-btn px-4 py-2 text-xs sm:text-sm font-bold bg-white hover:bg-amber-50 text-stone-800">
              ↩️ 한 수 무르기
            </button>
          ` : ''}
          <button type="button" id="btnOmokRematch" class="capy-btn px-4 py-2 text-xs sm:text-sm font-bold bg-amber-400 hover:bg-amber-300 text-stone-900">
            🔄 ${mode === 'ai' ? '새 판 시작' : '재대결 신청'}
          </button>
          <button type="button" id="btnOmokSurrender" class="capy-btn px-4 py-2 text-xs sm:text-sm font-bold bg-stone-100 hover:bg-rose-100 text-stone-700 hover:text-rose-800">
            🏳️ 기권하기
          </button>
        </div>
      </div>
    `;

    const canvas = container.querySelector('#omokCanvas');
    const g = canvas.getContext('2d');
    const myColorBadge = container.querySelector('#omokMyColorBadge');
    const moveCountEl = container.querySelector('#omokMoveCount');
    const turnPill = container.querySelector('#omokTurnPill');
    const resultBanner = container.querySelector('#omokResultBanner');
    const resultText = container.querySelector('#omokResultText');
    const resultSub = container.querySelector('#omokResultSub');
    const btnUndo = container.querySelector('#btnOmokUndo');
    const btnRematch = container.querySelector('#btnOmokRematch');
    const btnSurrender = container.querySelector('#btnOmokSurrender');

    function createEmptyBoard() {
      return Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));
    }

    function updateHUD() {
      myColorBadge.innerHTML = myColor === BLACK
        ? '<span class="w-3.5 h-3.5 rounded-full bg-stone-900 inline-block border border-stone-600"></span><span>나는 흑돌 (선공)</span>'
        : '<span class="w-3.5 h-3.5 rounded-full bg-white inline-block border-2 border-stone-400"></span><span>나는 백돌 (후공)</span>';

      moveCountEl.textContent = `${history.length}수`;

      if (gameOver) {
        turnPill.textContent = '대국 종료';
        turnPill.className = 'text-xs sm:text-sm font-extrabold px-3 py-1 rounded-full bg-amber-600 text-white';
      } else if (aiThinking) {
        turnPill.textContent = '🍊 AI 생각 중...';
        turnPill.className = 'text-xs sm:text-sm font-extrabold px-3 py-1 rounded-full bg-amber-500 text-white';
      } else if (currentTurn === myColor) {
        turnPill.textContent = currentTurn === BLACK ? '⚫ 내 차례 (흑돌)' : '⚪ 내 차례 (백돌)';
        turnPill.className = 'text-xs sm:text-sm font-extrabold px-3 py-1 rounded-full bg-emerald-600 text-white';
        setStatus('내 차례입니다! 원하는 교차점을 클릭해 돌을 놓으세요.');
      } else {
        turnPill.textContent = currentTurn === BLACK ? '⚫ 상대 차례 (흑돌)' : '⚪ 상대 차례 (백돌)';
        turnPill.className = 'text-xs sm:text-sm font-extrabold px-3 py-1 rounded-full bg-stone-700 text-white';
        setStatus('상대방이 수를 고민하고 있어요...');
      }

      if (btnUndo) {
        btnUndo.disabled = aiThinking || history.length < 2 || gameOver;
      }
      btnSurrender.disabled = gameOver;
    }

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    function getMetrics() {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const pad = Math.max(18, w * 0.055);
      const cell = (w - pad * 2) / (SIZE - 1);
      return { w, pad, cell };
    }

    function draw() {
      const { w, pad, cell } = getMetrics();
      if (w <= 0) return;

      // 따뜻한 나무 오목판 배경
      const grad = g.createLinearGradient(0, 0, w, w);
      grad.addColorStop(0, '#f0ce93');
      grad.addColorStop(0.5, '#e5ba73');
      grad.addColorStop(1, '#d8a559');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, w);

      // 은은한 나뭇결 선
      g.strokeStyle = 'rgba(138, 90, 50, 0.08)';
      g.lineWidth = 1;
      for (let i = 0; i < w; i += 14) {
        g.beginPath();
        g.moveTo(0, i);
        g.bezierCurveTo(w * 0.33, i + 3, w * 0.66, i - 3, w, i);
        g.stroke();
      }

      // 15x15 격자선
      g.strokeStyle = '#5c3c1e';
      g.lineWidth = 1.1;
      for (let i = 0; i < SIZE; i++) {
        const pos = pad + i * cell;
        g.beginPath();
        g.moveTo(pad, pos);
        g.lineTo(w - pad, pos);
        g.stroke();

        g.beginPath();
        g.moveTo(pos, pad);
        g.lineTo(pos, w - pad);
        g.stroke();
      }

      // 화점 & 천원
      const stars = [3, 7, 11];
      g.fillStyle = '#4a2c18';
      for (const sr of stars) {
        for (const sc of stars) {
          g.beginPath();
          g.arc(pad + sc * cell, pad + sr * cell, Math.max(3, cell * 0.11), 0, Math.PI * 2);
          g.fill();
        }
      }

      // 호버 미리보기 돌
      if (hoverCell && !gameOver && !aiThinking && currentTurn === myColor) {
        const [hr, hc] = hoverCell;
        if (board[hr][hc] === EMPTY) {
          const x = pad + hc * cell;
          const y = pad + hr * cell;
          g.save();
          g.globalAlpha = 0.38;
          drawStone(x, y, cell * 0.44, myColor);
          g.restore();
        }
      }

      // 놓인 돌들 렌더링
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          if (board[r][c] !== EMPTY) {
            drawStone(pad + c * cell, pad + r * cell, cell * 0.44, board[r][c]);
          }
        }
      }

      // 마지막 수 유자색 링 표시
      if (history.length > 0) {
        const last = history[history.length - 1];
        const lx = pad + last.c * cell;
        const ly = pad + last.r * cell;
        g.beginPath();
        g.arc(lx, ly, cell * 0.16, 0, Math.PI * 2);
        g.fillStyle = '#f97316';
        g.fill();
        g.lineWidth = 1.6;
        g.strokeStyle = '#fff7ed';
        g.stroke();
      }

      // 승리 5목 하이라이트
      if (winLine && winLine.length >= 5) {
        g.save();
        g.strokeStyle = '#f97316';
        g.lineWidth = Math.max(4, cell * 0.14);
        g.lineCap = 'round';
        g.shadowColor = 'rgba(249, 115, 22, 0.7)';
        g.shadowBlur = 10;
        const first = winLine[0];
        const last = winLine[winLine.length - 1];
        g.beginPath();
        g.moveTo(pad + first[1] * cell, pad + first[0] * cell);
        g.lineTo(pad + last[1] * cell, pad + last[0] * cell);
        g.stroke();
        g.restore();
      }
    }

    function drawStone(x, y, radius, color) {
      g.save();
      // 그림자
      g.beginPath();
      g.arc(x + 1.5, y + 2, radius, 0, Math.PI * 2);
      g.fillStyle = 'rgba(40, 22, 10, 0.28)';
      g.fill();

      // 돌 그라데이션
      const sg = g.createRadialGradient(
        x - radius * 0.32,
        y - radius * 0.32,
        radius * 0.1,
        x,
        y,
        radius
      );
      if (color === BLACK) {
        sg.addColorStop(0, '#57534e');
        sg.addColorStop(0.35, '#292524');
        sg.addColorStop(1, '#0c0a09');
      } else {
        sg.addColorStop(0, '#ffffff');
        sg.addColorStop(0.7, '#f5f0e8');
        sg.addColorStop(1, '#d6cfc4');
      }
      g.beginPath();
      g.arc(x, y, radius, 0, Math.PI * 2);
      g.fillStyle = sg;
      g.fill();
      g.lineWidth = 0.8;
      g.strokeStyle = color === BLACK ? '#0c0a09' : '#b8afa2';
      g.stroke();
      g.restore();
    }

    function finishGame(winnerColor, reasonText) {
      gameOver = true;
      aiThinking = false;
      clearTimeout(aiTimer);

      const isDraw = winnerColor === 0;
      const iWon = winnerColor === myColor;
      resultBanner.classList.remove('hidden');

      if (isDraw) {
        resultText.textContent = '🤝 무승부! 팽팽한 승부였어요!';
        resultSub.textContent = '오목판이 가득 찼습니다.';
      } else if (iWon) {
        resultText.textContent = '🎉 승리했습니다! 유자 카피바라 만세! 🍊';
        resultSub.textContent = reasonText || (winnerColor === BLACK ? '흑돌 5목 완성!' : '백돌 5목 완성!');
        Sound.win();
      } else {
        resultText.textContent = '😢 아쉽게 패배했어요!';
        resultSub.textContent = reasonText || (winnerColor === BLACK ? '흑돌 5목 완성!' : '백돌 5목 완성!');
        Sound.lose();
      }
      setStatus(resultText.textContent);
      updateHUD();
      draw();
    }

    function placeStone(r, c, color, fromNetwork = false) {
      if (gameOver || board[r][c] !== EMPTY) return false;
      board[r][c] = color;
      history.push({ r, c, color });
      Sound.stone();

      if (!fromNetwork && mode === 'multiplayer') {
        sendEvent({ kind: 'omok_move', r, c, color });
      }

      const won = checkWin(board, r, c, color);
      if (won) {
        winLine = won;
        finishGame(color);
        return true;
      }

      if (history.length >= SIZE * SIZE) {
        finishGame(0);
        return true;
      }

      currentTurn = color === BLACK ? WHITE : BLACK;
      updateHUD();
      draw();

      if (mode === 'ai' && currentTurn !== myColor && !gameOver) {
        triggerAITurn();
      }
      return true;
    }

    function triggerAITurn() {
      aiThinking = true;
      updateHUD();
      const delay = difficulty === 'hard' ? 220 : difficulty === 'medium' ? 280 : 320;
      aiTimer = setTimeout(() => {
        if (gameOver) return;
        const aiColor = myColor === BLACK ? WHITE : BLACK;
        const move = pickAIMove(board, aiColor, difficulty);
        aiThinking = false;
        if (move) {
          placeStone(move[0], move[1], aiColor, true);
        }
      }, delay);
    }

    function resetBoard(swapColors = false) {
      clearTimeout(aiTimer);
      board = createEmptyBoard();
      history = [];
      winLine = null;
      gameOver = false;
      aiThinking = false;
      rematchOfferedByMe = false;
      rematchOfferedByOpp = false;
      currentTurn = BLACK;
      if (swapColors) {
        roundCount++;
        myColor = myColor === BLACK ? WHITE : BLACK;
      }
      resultBanner.classList.add('hidden');
      btnRematch.textContent = mode === 'ai' ? '🔄 새 판 시작' : '🔄 재대결 신청';
      btnRematch.disabled = false;
      updateHUD();
      draw();
    }

    // 포인터 좌표 → 격자 변환
    function eventToCell(e) {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const { pad, cell } = getMetrics();
      const c = Math.round((x - pad) / cell);
      const r = Math.round((y - pad) / cell);
      if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;
      return [r, c];
    }

    const onPointerMove = (e) => {
      const cellPos = eventToCell(e);
      if (
        (!cellPos && hoverCell) ||
        (cellPos && (!hoverCell || cellPos[0] !== hoverCell[0] || cellPos[1] !== hoverCell[1]))
      ) {
        hoverCell = cellPos;
        draw();
      }
    };

    const onPointerLeave = () => {
      hoverCell = null;
      draw();
    };

    const onBoardClick = (e) => {
      if (gameOver || aiThinking || currentTurn !== myColor) return;
      const cellPos = eventToCell(e);
      if (!cellPos) return;
      const [r, c] = cellPos;
      if (board[r][c] !== EMPTY) return;
      placeStone(r, c, myColor, false);
    };

    canvas.addEventListener('mousemove', onPointerMove);
    canvas.addEventListener('mouseleave', onPointerLeave);
    canvas.addEventListener('click', onBoardClick);

    if (btnUndo) {
      btnUndo.addEventListener('click', () => {
        if (aiThinking || gameOver || history.length < 2) return;
        for (let i = 0; i < 2; i++) {
          const last = history.pop();
          if (last) board[last.r][last.c] = EMPTY;
        }
        currentTurn = myColor;
        updateHUD();
        draw();
        showToast('↩️ 한 수 물렀습니다!');
      });
    }

    btnSurrender.addEventListener('click', () => {
      if (gameOver) return;
      const oppColor = myColor === BLACK ? WHITE : BLACK;
      if (mode === 'multiplayer') {
        sendEvent({ kind: 'omok_surrender' });
      }
      finishGame(oppColor, '기권으로 대국이 종료되었습니다.');
    });

    btnRematch.addEventListener('click', () => {
      if (mode === 'ai') {
        resetBoard(false);
        showToast('🍊 새로운 오목 판을 시작합니다!');
        return;
      }
      if (rematchOfferedByOpp) {
        sendEvent({ kind: 'omok_rematch_accept' });
        resetBoard(true);
        showToast('🔄 재대결 시작! 흑/백이 교대되었습니다.');
      } else if (!rematchOfferedByMe) {
        rematchOfferedByMe = true;
        btnRematch.textContent = '⏳ 재대결 수락 대기중...';
        btnRematch.disabled = true;
        sendEvent({ kind: 'omok_rematch_req' });
        showToast('🔄 상대방에게 재대결을 신청했습니다!');
      }
    });

    window.addEventListener('resize', resizeCanvas);
    setTimeout(resizeCanvas, 20);
    updateHUD();

    return {
      onMessage(msg) {
        if (msg.kind === 'omok_move') {
          if (msg.color === currentTurn && board[msg.r][msg.c] === EMPTY) {
            placeStone(msg.r, msg.c, msg.color, true);
          }
        } else if (msg.kind === 'omok_surrender') {
          finishGame(myColor, '상대방이 기권하여 승리했습니다!');
        } else if (msg.kind === 'omok_rematch_req') {
          rematchOfferedByOpp = true;
          btnRematch.textContent = '✅ 재대결 수락하기';
          btnRematch.disabled = false;
          Sound.notify();
          showToast('🔄 상대방이 재대결을 신청했어요! [재대결 수락하기]를 눌러주세요.');
        } else if (msg.kind === 'omok_rematch_accept') {
          resetBoard(true);
          Sound.notify();
          showToast('🔄 상대방이 수락했어요! 흑/백이 교대되어 새 판을 시작합니다.');
        }
      },
      onOpponentLeave() {
        if (!gameOver) {
          finishGame(myColor, '상대방이 접속을 종료하여 부전승 처리되었습니다.');
        }
      },
      destroy() {
        clearTimeout(aiTimer);
        window.removeEventListener('resize', resizeCanvas);
        canvas.removeEventListener('mousemove', onPointerMove);
        canvas.removeEventListener('mouseleave', onPointerLeave);
        canvas.removeEventListener('click', onBoardClick);
      }
    };
  }

  // CapyHub 레지스트리에 오목 등록
  window.CapyHub.registerGame({
    id: 'omok',
    title: '카피바라 오목',
    tag: '전략 보드 · 15×15',
    description: '따뜻한 나무 오목판 위에서 가로·세로·대각선 5목을 먼저 완성하세요! AI 상/중/하와 실시간 1:1 대전을 지원합니다.',
    controlsHint: '마우스 클릭 또는 터치로 원하는 교차점에 돌을 놓으세요 (흑돌 선공)',
    badgeColor: 'bg-stone-100 text-stone-800 border border-stone-300',
    syncMode: 'turn',
    aiLabels: {
      easy: { label: '하', desc: '느긋한 입문 AI' },
      medium: { label: '중', desc: '똑똑한 균형 AI' },
      hard: { label: '상', desc: '수읽기 고수 AI' }
    },
    iconSvg: `
      <svg viewBox="0 0 64 64" class="w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <rect width="64" height="64" fill="#f3d49b"/>
        <path d="M16 8 V56 M32 8 V56 M48 8 V56 M8 16 H56 M8 32 H56 M8 48 H56" stroke="#7c4f26" stroke-width="1.8"/>
        <circle cx="16" cy="16" r="6.5" fill="#1c1917" stroke="#0c0a09" stroke-width="1.5"/>
        <circle cx="32" cy="32" r="6.5" fill="#1c1917" stroke="#0c0a09" stroke-width="1.5"/>
        <circle cx="48" cy="48" r="6.5" fill="#1c1917" stroke="#0c0a09" stroke-width="1.5"/>
        <circle cx="48" cy="16" r="6.5" fill="#fffdf9" stroke="#a8a29e" stroke-width="1.5"/>
        <circle cx="16" cy="48" r="6.5" fill="#fffdf9" stroke="#a8a29e" stroke-width="1.5"/>
        <circle cx="32" cy="32" r="2.2" fill="#f97316"/>
      </svg>
    `,
    mount: mountOmok
  });
})();
