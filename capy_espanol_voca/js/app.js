import { SRSStore } from './srs.js';
import { speaker } from './speech.js';

const POS_LABELS = {
  noun: { ko: '명사', en: 'noun', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
  verb: { ko: '동사', en: 'verb', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  adjective: { ko: '형용사', en: 'adjective', badge: 'bg-violet-50 text-violet-800 border-violet-200' },
  adverb: { ko: '부사', en: 'adverb', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  preposition: { ko: '전치사', en: 'preposition', badge: 'bg-stone-100 text-stone-700 border-stone-200' },
  conjunction: { ko: '접속사', en: 'conjunction', badge: 'bg-stone-100 text-stone-700 border-stone-200' },
  pronoun: { ko: '대명사', en: 'pronoun', badge: 'bg-stone-100 text-stone-700 border-stone-200' },
  determiner: { ko: '한정사', en: 'determiner', badge: 'bg-stone-100 text-stone-700 border-stone-200' },
  numeral: { ko: '수사', en: 'numeral', badge: 'bg-stone-100 text-stone-700 border-stone-200' },
  interjection: { ko: '감탄사', en: 'interjection', badge: 'bg-pink-50 text-pink-800 border-pink-200' },
};

const DIFF_LABELS = {
  beginner: { ko: '기초', cefr: 'A1–A2', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  intermediate: { ko: '중급', cefr: 'B1–B2', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  advanced: { ko: '고급', cefr: 'C1–C2', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

const OTHER_POS = new Set(['preposition', 'conjunction', 'pronoun', 'determiner', 'numeral', 'interjection']);
const ACCENT_CHARS = ['á', 'é', 'í', 'ó', 'ú', 'ü', 'ñ'];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function isTrickyNoun(w) {
  if (w.pos !== 'noun') return false;
  const s = w.spanish;
  if (w.gender === 'feminine' && w.article === 'el') return true; // el agua, el alma...
  if (s.endsWith('a') && w.gender === 'masculine') return true;
  if (s.endsWith('o') && w.gender === 'feminine') return true;
  if (w.gender === 'masculine/feminine') return true;
  if (w.article === 'los' || w.article === 'las') return true;
  if (!s.endsWith('a') && !s.endsWith('o') && !s.endsWith('ción') && !s.endsWith('sión') && !s.endsWith('dad') && !s.endsWith('tad')) {
    return true;
  }
  return false;
}

function genderHintReason(w) {
  if (w.pos !== 'noun') return '';
  if (w.gender === 'feminine' && w.article === 'el') {
    return `강세 a/ha 예외: 여성명사이지만 발음상 단수 정관사는 "el"을 씁니다 (복수: las).`;
  }
  if (w.spanish.endsWith('ma') && w.gender === 'masculine') {
    return `그리스어 유래 -ma 명사는 대부분 남성명사(el)입니다.`;
  }
  if (w.spanish.endsWith('a') && w.gender === 'masculine') {
    return `-a로 끝나지만 남성명사(el)인 주요 예외 단어입니다.`;
  }
  if (w.spanish.endsWith('o') && w.gender === 'feminine') {
    return `-o로 끝나지만 여성명사(la)인 대표 예외 단어입니다.`;
  }
  if (w.gender === 'masculine/feminine') {
    return `형태 변화 없이 지칭 대상의 성별에 따라 el / la를 모두 쓰는 남녀공통 명사입니다.`;
  }
  if (w.article === 'los' || w.article === 'las') {
    return `항상 복수형(${w.article})으로 쓰이는 명사입니다.`;
  }
  if (w.spanish.endsWith('ción') || w.spanish.endsWith('sión') || w.spanish.endsWith('dad') || w.spanish.endsWith('tad') || w.spanish.endsWith('tud')) {
    return `-ción / -sión / -dad / -tad / -tud 어미 명사는 여성명사(la)입니다.`;
  }
  if (w.spanish.endsWith('je') && w.gender === 'masculine') {
    return `-je로 끝나는 명사는 대부분 남성명사(el)입니다.`;
  }
  return '';
}

function formatGenderBadge(w) {
  if (w.pos !== 'noun' || !w.gender) return '';
  if (w.gender === 'masculine') {
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border gender-m">♂ ${esc(w.article)} · 남성</span>`;
  }
  if (w.gender === 'feminine') {
    const extra = w.article === 'el' ? ' (el 예외)' : '';
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border gender-f">♀ ${esc(w.article)} · 여성${extra}</span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border gender-mf">⚥ el/la · 공통</span>`;
}

function formatPosBadge(pos) {
  const info = POS_LABELS[pos] || { ko: pos, en: pos, badge: 'bg-stone-100 text-stone-700 border-stone-200' };
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${info.badge}">${info.ko} · ${info.en}</span>`;
}

function formatDiffBadge(diff) {
  const info = DIFF_LABELS[diff] || { ko: diff, cefr: '', badge: 'bg-stone-100 text-stone-700 border-stone-200' };
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${info.badge}">${info.ko} ${info.cefr}</span>`;
}

function speakWord(w, settings) {
  if (!w) return;
  const text = w.pos === 'noun' && w.article && w.article !== 'el/la'
    ? `${w.article} ${w.spanish}`
    : w.spanish;
  speaker.speak(text, { lang: settings.speechLang, rate: settings.speechRate });
}

class CapyEspanolApp {
  constructor() {
    this.store = new SRSStore();
    this.words = [];
    this.byPos = new Map();
    this.activeTab = 'dashboard'; // dashboard | flashcard | quiz | gender | typing | wordbook

    this.filters = {
      difficulty: 'all', // all | beginner | intermediate | advanced
      pos: 'all',        // all | noun | verb | adjective | adverb | other
      gender: 'all',     // all | masculine | feminine | masculine/feminine
      scope: 'smart',    // smart | due | new | difficult | starred | all
      trickyOnly: false, // used in gender blitz
    };

    // Active session states
    this.fc = { queue: [], index: 0, flipped: false, reviewed: 0, againCount: 0, againIds: new Set(), done: false };
    this.quiz = { queue: [], index: 0, options: [], answered: null, score: 0, combo: 0, bestCombo: 0, wrongIds: [], done: false };
    this.gb = { queue: [], index: 0, answered: null, score: 0, combo: 0, bestCombo: 0, wrongIds: [], done: false };
    this.typing = { queue: [], index: 0, hintLevel: 0, status: null, score: 0, wrongIds: [], done: false, showGenderHint: true };

    // Wordbook state
    this.wb = { query: '', status: 'all', sort: 'id', page: 1, pageSize: 50 };

    this.toastTimer = null;
    this.root = document.getElementById('appMain');
  }

  async init() {
    this.bindGlobalNav();
    this.bindKeyboard();
    this.renderLoading();

    try {
      const res = await fetch('./data/spanish_vocab.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      this.words = payload.words || [];
      for (const w of this.words) {
        if (!this.byPos.has(w.pos)) this.byPos.set(w.pos, []);
        this.byPos.get(w.pos).push(w);
      }
      this.updateHeaderBadges();
      this.render();
    } catch (err) {
      this.root.innerHTML = `
        <div class="bg-white rounded-3xl border border-rose-200 p-8 text-center max-w-lg mx-auto mt-10">
          <p class="text-3xl mb-3">🍊</p>
          <h2 class="text-lg font-extrabold text-stone-900 mb-2">단어 데이터를 불러오지 못했어요</h2>
          <p class="text-sm text-stone-600 mb-4">로컬 파일을 직접 열었거나 네트워크 오류가 발생했습니다.<br/>(${esc(err.message)})</p>
          <button type="button" onclick="location.reload()" class="px-4 py-2 rounded-xl bg-stone-900 text-white text-sm font-bold">다시 시도</button>
        </div>
      `;
    }
  }

  showToast(msg) {
    const el = document.getElementById('toast');
    const txt = document.getElementById('toastMsg');
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  updateHeaderBadges() {
    const streakEl = document.getElementById('headerStreak');
    const todayEl = document.getElementById('headerToday');
    if (streakEl) streakEl.textContent = `${this.store.getStreak()}일 연속`;
    if (todayEl) todayEl.textContent = `${this.store.getTodayCount()}/${this.store.state.settings.dailyGoal}`;
  }

  bindGlobalNav() {
    document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-nav-tab');
        this.switchTab(tab);
      });
    });
  }

  switchTab(tab, { autoStart = false } = {}) {
    speaker.stop();
    this.activeTab = tab;
    document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-nav-tab') === tab;
      btn.classList.toggle('bg-stone-900', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('border-stone-900', active);
      btn.classList.toggle('bg-white', !active);
      btn.classList.toggle('text-stone-700', !active);
      btn.classList.toggle('border-amber-200/90', !active);
    });

    if (tab === 'flashcard' && (autoStart || this.fc.queue.length === 0)) this.startFlashcards();
    if (tab === 'quiz' && (autoStart || this.quiz.queue.length === 0)) this.startQuiz();
    if (tab === 'gender' && (autoStart || this.gb.queue.length === 0)) this.startGenderBlitz();
    if (tab === 'typing' && (autoStart || this.typing.queue.length === 0)) this.startTyping();

    this.render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (this.activeTab === 'flashcard' && !inInput && !this.fc.done && this.fc.queue.length) {
        const cur = this.fc.queue[this.fc.index];
        if (e.code === 'Space') {
          e.preventDefault();
          this.flipFlashcard();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          speakWord(cur, this.store.state.settings);
        } else if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          this.toggleCurrentStar(cur.id);
        } else if (this.fc.flipped && ['1', '2', '3', '4'].includes(e.key)) {
          e.preventDefault();
          this.rateFlashcard(Number(e.key));
        }
      } else if (this.activeTab === 'quiz' && !inInput && !this.quiz.done && this.quiz.queue.length) {
        if (this.quiz.answered === null && ['1', '2', '3', '4'].includes(e.key)) {
          e.preventDefault();
          const idx = Number(e.key) - 1;
          if (this.quiz.options[idx]) this.answerQuiz(this.quiz.options[idx].id);
        } else if (this.quiz.answered !== null && (e.key === 'Enter' || e.code === 'Space')) {
          e.preventDefault();
          this.nextQuiz();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          speakWord(this.quiz.queue[this.quiz.index], this.store.state.settings);
        }
      } else if (this.activeTab === 'gender' && !inInput && !this.gb.done && this.gb.queue.length) {
        if (this.gb.answered === null) {
          if (e.key === '1') { e.preventDefault(); this.answerGender('masculine'); }
          if (e.key === '2') { e.preventDefault(); this.answerGender('feminine'); }
          if (e.key === '3') { e.preventDefault(); this.answerGender('masculine/feminine'); }
        } else if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          this.nextGender();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          speakWord(this.gb.queue[this.gb.index], this.store.state.settings);
        }
      }
    });
  }

  renderLoading() {
    this.root.innerHTML = `
      <div class="bg-white rounded-3xl border border-amber-200 p-12 text-center max-w-md mx-auto mt-10">
        <div class="text-4xl mb-3 animate-bounce">🍊</div>
        <p class="text-sm font-bold text-stone-800">스페인어 4,000단어를 불러오는 중...</p>
        <p class="text-xs text-stone-500 mt-1">기초 2,000 · 중급 1,000 · 고급 1,000</p>
      </div>
    `;
  }

  /**
   * Filter words according to current study filters
   */
  getFilteredWords({ nounsOnly = false, overrideFilters = null } = {}) {
    const f = { ...this.filters, ...(overrideFilters || {}) };
    const now = Date.now();

    return this.words.filter((w) => {
      if (nounsOnly && w.pos !== 'noun') return false;
      if (f.difficulty !== 'all' && w.difficulty !== f.difficulty) return false;
      if (!nounsOnly && f.pos !== 'all') {
        if (f.pos === 'other') {
          if (!OTHER_POS.has(w.pos)) return false;
        } else if (w.pos !== f.pos) {
          return false;
        }
      }
      if (f.gender !== 'all') {
        if (w.pos !== 'noun' || w.gender !== f.gender) return false;
      }
      if (nounsOnly && f.trickyOnly && !isTrickyNoun(w)) return false;

      if (f.scope === 'due') {
        return this.store.getStatus(w.id, now) === 'due';
      }
      if (f.scope === 'new') {
        return this.store.getStatus(w.id, now) === 'new';
      }
      if (f.scope === 'starred') {
        return this.store.isStarred(w.id);
      }
      if (f.scope === 'difficult') {
        const c = this.store.getCard(w.id);
        return Boolean(c && (c.wrong >= 1 || c.lapses >= 1));
      }
      return true;
    });
  }

  /**
   * Smart queue builder: prioritizes Due reviews -> Difficult -> New words
   */
  buildSessionQueue({ nounsOnly = false, customIds = null } = {}) {
    const limit = this.store.state.settings.sessionSize || 20;
    if (customIds && customIds.length) {
      const idSet = new Set(customIds);
      return shuffle(this.words.filter((w) => idSet.has(w.id)));
    }

    const pool = this.getFilteredWords({ nounsOnly });
    if (!pool.length) return [];

    if (this.filters.scope === 'smart') {
      const now = Date.now();
      const due = [];
      const newWords = [];
      const rest = [];
      for (const w of pool) {
        const st = this.store.getStatus(w.id, now);
        if (st === 'due') due.push(w);
        else if (st === 'new') newWords.push(w);
        else rest.push(w);
      }
      // Sort due by oldest due first
      due.sort((a, b) => (this.store.getCard(a.id)?.due || 0) - (this.store.getCard(b.id)?.due || 0));
      const picked = [
        ...due.slice(0, limit),
        ...shuffle(newWords).slice(0, Math.max(0, limit - due.length)),
      ];
      if (picked.length < limit) {
        picked.push(...shuffle(rest).slice(0, limit - picked.length));
      }
      return picked.slice(0, limit);
    }

    return shuffle(pool).slice(0, limit);
  }

  // ==================== SESSION STARTERS ====================
  startFlashcards(customIds = null) {
    const queue = this.buildSessionQueue({ customIds });
    this.fc = { queue, index: 0, flipped: false, reviewed: 0, againCount: 0, againIds: new Set(), done: false };
    if (queue.length && this.store.state.settings.autoSpeak && this.store.state.settings.direction === 'es-en') {
      setTimeout(() => speakWord(queue[0], this.store.state.settings), 120);
    }
  }

  startQuiz(customIds = null) {
    const queue = this.buildSessionQueue({ customIds });
    this.quiz = { queue, index: 0, options: [], answered: null, score: 0, combo: 0, bestCombo: 0, wrongIds: [], done: false };
    if (queue.length) {
      this.quiz.options = this.buildQuizOptions(queue[0]);
      if (this.store.state.settings.autoSpeak && this.store.state.settings.direction === 'es-en') {
        setTimeout(() => speakWord(queue[0], this.store.state.settings), 120);
      }
    }
  }

  buildQuizOptions(target) {
    const samePos = (this.byPos.get(target.pos) || this.words).filter(
      (w) => w.id !== target.id && w.english.toLowerCase() !== target.english.toLowerCase()
    );
    const samePosAndDiff = samePos.filter((w) => w.difficulty === target.difficulty);
    const source = samePosAndDiff.length >= 6 ? samePosAndDiff : samePos;
    const distractors = [];
    const usedEn = new Set([target.english.toLowerCase()]);
    for (const cand of shuffle(source)) {
      if (distractors.length >= 3) break;
      const key = cand.english.toLowerCase();
      if (usedEn.has(key)) continue;
      usedEn.add(key);
      distractors.push(cand);
    }
    return shuffle([target, ...distractors]);
  }

  startGenderBlitz(customIds = null) {
    const queue = this.buildSessionQueue({ nounsOnly: true, customIds });
    this.gb = { queue, index: 0, answered: null, score: 0, combo: 0, bestCombo: 0, wrongIds: [], done: false };
  }

  startTyping(customIds = null) {
    const queue = this.buildSessionQueue({ customIds });
    this.typing = { queue, index: 0, hintLevel: 0, status: null, score: 0, wrongIds: [], done: false, showGenderHint: this.typing.showGenderHint };
  }

  // ==================== ACTIONS ====================
  flipFlashcard() {
    if (!this.fc.queue.length || this.fc.done) return;
    this.fc.flipped = !this.fc.flipped;
    const cur = this.fc.queue[this.fc.index];
    if (this.fc.flipped && this.store.state.settings.autoSpeak) {
      speakWord(cur, this.store.state.settings);
    }
    this.render();
  }

  rateFlashcard(rating) {
    if (!this.fc.queue.length || this.fc.done) return;
    const cur = this.fc.queue[this.fc.index];
    this.store.review(cur.id, rating);
    this.fc.reviewed += 1;

    if (rating === 1) {
      this.fc.againCount += 1;
      this.fc.againIds.add(cur.id);
      // Re-insert 3 cards ahead so learner practices again in the same session
      const insertAt = Math.min(this.fc.queue.length, this.fc.index + 4);
      this.fc.queue.splice(insertAt, 0, cur);
    }

    this.fc.index += 1;
    this.fc.flipped = false;
    if (this.fc.index >= this.fc.queue.length) {
      this.fc.done = true;
    } else if (this.store.state.settings.autoSpeak && this.store.state.settings.direction === 'es-en') {
      setTimeout(() => speakWord(this.fc.queue[this.fc.index], this.store.state.settings), 120);
    }
    this.updateHeaderBadges();
    this.render();
  }

  toggleCurrentStar(id) {
    const nowStarred = this.store.toggleStar(id);
    this.showToast(nowStarred ? '★ 즐겨찾기에 추가했어요!' : '즐겨찾기에서 해제했어요.');
    this.render();
  }

  answerQuiz(chosenId) {
    if (this.quiz.answered !== null) return;
    const cur = this.quiz.queue[this.quiz.index];
    const correct = chosenId === cur.id;
    this.quiz.answered = chosenId;

    if (correct) {
      this.quiz.score += 1;
      this.quiz.combo += 1;
      this.quiz.bestCombo = Math.max(this.quiz.bestCombo, this.quiz.combo);
      this.store.review(cur.id, 3);
    } else {
      this.quiz.combo = 0;
      this.quiz.wrongIds.push(cur.id);
      this.store.review(cur.id, 1);
    }

    if (this.store.state.settings.autoSpeak) {
      speakWord(cur, this.store.state.settings);
    }
    this.updateHeaderBadges();
    this.render();
  }

  nextQuiz() {
    this.quiz.index += 1;
    this.quiz.answered = null;
    if (this.quiz.index >= this.quiz.queue.length) {
      this.quiz.done = true;
    } else {
      this.quiz.options = this.buildQuizOptions(this.quiz.queue[this.quiz.index]);
      if (this.store.state.settings.autoSpeak && this.store.state.settings.direction === 'es-en') {
        setTimeout(() => speakWord(this.quiz.queue[this.quiz.index], this.store.state.settings), 120);
      }
    }
    this.render();
  }

  answerGender(chosenGender) {
    if (this.gb.answered !== null) return;
    const cur = this.gb.queue[this.gb.index];
    const correct = chosenGender === cur.gender;
    this.gb.answered = chosenGender;

    if (correct) {
      this.gb.score += 1;
      this.gb.combo += 1;
      this.gb.bestCombo = Math.max(this.gb.bestCombo, this.gb.combo);
      this.store.review(cur.id, 3);
    } else {
      this.gb.combo = 0;
      this.gb.wrongIds.push(cur.id);
      this.store.review(cur.id, 1);
    }

    if (this.store.state.settings.autoSpeak) {
      speakWord(cur, this.store.state.settings);
    }
    this.updateHeaderBadges();
    this.render();
  }

  nextGender() {
    this.gb.index += 1;
    this.gb.answered = null;
    if (this.gb.index >= this.gb.queue.length) {
      this.gb.done = true;
    }
    this.render();
  }

  checkTyping(rawInput) {
    const cur = this.typing.queue[this.typing.index];
    const val = (rawInput || '').trim().toLowerCase();
    if (!val) return;

    const target = cur.spanish.toLowerCase();
    // Allow optional article prefix like "el libro"
    const targetWithArticle = cur.pos === 'noun' && cur.article && cur.article !== 'el/la'
      ? `${cur.article} ${target}`
      : null;

    if (val === target || (targetWithArticle && val === targetWithArticle)) {
      this.typing.status = 'exact';
      this.typing.score += 1;
      this.store.review(cur.id, this.typing.hintLevel === 0 ? 4 : 3);
      if (this.store.state.settings.autoSpeak) speakWord(cur, this.store.state.settings);
      this.updateHeaderBadges();
      this.render();
      return;
    }

    if (stripAccents(val) === stripAccents(target) || (targetWithArticle && stripAccents(val) === stripAccents(targetWithArticle))) {
      this.typing.status = 'accent';
      if (this.store.state.settings.autoSpeak) speakWord(cur, this.store.state.settings);
      this.render();
      return;
    }

    this.typing.status = 'wrong';
    this.typing.wrongIds.push(cur.id);
    this.store.review(cur.id, 1);
    if (this.store.state.settings.autoSpeak) speakWord(cur, this.store.state.settings);
    this.updateHeaderBadges();
    this.render();
  }

  nextTyping() {
    this.typing.index += 1;
    this.typing.hintLevel = 0;
    this.typing.status = null;
    if (this.typing.index >= this.typing.queue.length) {
      this.typing.done = true;
    }
    this.render();
    setTimeout(() => {
      const inp = document.getElementById('typingInput');
      if (inp) inp.focus();
    }, 30);
  }

  // ==================== SHARED FILTER BAR ====================
  renderFilterBar({ showPos = true, showGender = true, showTrickyToggle = false, onRestart = 'flashcard' } = {}) {
    const f = this.filters;
    const s = this.store.state.settings;
    const matchedCount = this.getFilteredWords({ nounsOnly: !showPos }).length;

    return `
      <section class="bg-white/95 rounded-3xl border border-amber-200/90 p-4 sm:p-5 mb-5 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="flex items-center gap-2">
            <span class="text-xs font-extrabold text-stone-800">🎯 학습 범위 설정</span>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">조건 일치 ${matchedCount.toLocaleString()}단어</span>
          </div>
          <div class="flex items-center gap-2">
            <label class="text-[11px] font-semibold text-stone-500">세션 크기</label>
            <select data-setting-session-size class="text-xs font-bold bg-stone-50 border border-amber-200 rounded-xl px-2 py-1 text-stone-800 focus:outline-none focus:border-amber-400">
              ${[10, 20, 30, 50].map((n) => `<option value="${n}" ${s.sessionSize === n ? 'selected' : ''}>${n}단어</option>`).join('')}
            </select>
            <button type="button" data-apply-filters="${onRestart}"
              class="study-btn px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-2xs">
              새 세트 시작
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label class="block text-[10px] font-bold text-stone-400 mb-1">난이도</label>
            <select data-filter="difficulty" class="w-full text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2 text-stone-800">
              <option value="all" ${f.difficulty === 'all' ? 'selected' : ''}>전체 (4,000)</option>
              <option value="beginner" ${f.difficulty === 'beginner' ? 'selected' : ''}>기초 A1–A2 (2,000)</option>
              <option value="intermediate" ${f.difficulty === 'intermediate' ? 'selected' : ''}>중급 B1–B2 (1,000)</option>
              <option value="advanced" ${f.difficulty === 'advanced' ? 'selected' : ''}>고급 C1–C2 (1,000)</option>
            </select>
          </div>

          ${showPos ? `
          <div>
            <label class="block text-[10px] font-bold text-stone-400 mb-1">품사 (POS)</label>
            <select data-filter="pos" class="w-full text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2 text-stone-800">
              <option value="all" ${f.pos === 'all' ? 'selected' : ''}>전체 품사</option>
              <option value="noun" ${f.pos === 'noun' ? 'selected' : ''}>명사 (noun · 1,900)</option>
              <option value="verb" ${f.pos === 'verb' ? 'selected' : ''}>동사 (verb · 1,040)</option>
              <option value="adjective" ${f.pos === 'adjective' ? 'selected' : ''}>형용사 (adj · 740)</option>
              <option value="adverb" ${f.pos === 'adverb' ? 'selected' : ''}>부사 (adv · 173)</option>
              <option value="other" ${f.pos === 'other' ? 'selected' : ''}>기타 기능어 (147)</option>
            </select>
          </div>` : ''}

          ${showGender ? `
          <div>
            <label class="block text-[10px] font-bold text-stone-400 mb-1">명사 성별</label>
            <select data-filter="gender" class="w-full text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2 text-stone-800">
              <option value="all" ${f.gender === 'all' ? 'selected' : ''}>성별 전체</option>
              <option value="masculine" ${f.gender === 'masculine' ? 'selected' : ''}>♂ 남성 (el · 902)</option>
              <option value="feminine" ${f.gender === 'feminine' ? 'selected' : ''}>♀ 여성 (la · 944)</option>
              <option value="masculine/feminine" ${f.gender === 'masculine/feminine' ? 'selected' : ''}>⚥ 공통 (el/la · 54)</option>
            </select>
          </div>` : ''}

          <div>
            <label class="block text-[10px] font-bold text-stone-400 mb-1">추출 방식</label>
            <select data-filter="scope" class="w-full text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2 text-stone-800">
              <option value="smart" ${f.scope === 'smart' ? 'selected' : ''}>스마트 SRS (복습+신규)</option>
              <option value="due" ${f.scope === 'due' ? 'selected' : ''}>오늘 복습 대기만</option>
              <option value="new" ${f.scope === 'new' ? 'selected' : ''}>미학습 단어만</option>
              <option value="difficult" ${f.scope === 'difficult' ? 'selected' : ''}>오답·어려운 단어</option>
              <option value="starred" ${f.scope === 'starred' ? 'selected' : ''}>★ 즐겨찾기만</option>
              <option value="all" ${f.scope === 'all' ? 'selected' : ''}>랜덤 셔플</option>
            </select>
          </div>

          ${showTrickyToggle ? `
          <div class="flex items-end">
            <label class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border cursor-pointer text-xs font-bold ${
              f.trickyOnly ? 'bg-rose-50 border-rose-300 text-rose-800' : 'bg-stone-50 border-stone-200 text-stone-700'
            }">
              <span>🔥 함정 명사만</span>
              <input type="checkbox" data-filter-tricky ${f.trickyOnly ? 'checked' : ''} class="accent-rose-600 w-4 h-4" />
            </label>
          </div>` : ''}
        </div>
      </section>
    `;
  }

  bindFilterEvents(mode) {
    this.root.querySelectorAll('[data-filter]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const key = sel.getAttribute('data-filter');
        this.filters[key] = e.target.value;
        if (key === 'gender' && e.target.value !== 'all') {
          this.filters.pos = 'noun';
        }
        this.restartMode(mode);
      });
    });

    const tricky = this.root.querySelector('[data-filter-tricky]');
    if (tricky) {
      tricky.addEventListener('change', (e) => {
        this.filters.trickyOnly = e.target.checked;
        this.restartMode(mode);
      });
    }

    const sizeSel = this.root.querySelector('[data-setting-session-size]');
    if (sizeSel) {
      sizeSel.addEventListener('change', (e) => {
        this.store.updateSettings({ sessionSize: Number(e.target.value) });
        this.restartMode(mode);
      });
    }

    const applyBtn = this.root.querySelector('[data-apply-filters]');
    if (applyBtn) {
      applyBtn.addEventListener('click', () => this.restartMode(mode));
    }
  }

  restartMode(mode) {
    if (mode === 'flashcard') this.startFlashcards();
    else if (mode === 'quiz') this.startQuiz();
    else if (mode === 'gender') this.startGenderBlitz();
    else if (mode === 'typing') this.startTyping();
    this.render();
  }

  // ==================== VIEWS ====================
  render() {
    if (this.activeTab === 'dashboard') this.renderDashboard();
    else if (this.activeTab === 'flashcard') this.renderFlashcardView();
    else if (this.activeTab === 'quiz') this.renderQuizView();
    else if (this.activeTab === 'gender') this.renderGenderView();
    else if (this.activeTab === 'typing') this.renderTypingView();
    else if (this.activeTab === 'wordbook') this.renderWordbookView();
  }

  renderDashboard() {
    const sum = this.store.getSummary(this.words);
    const s = this.store.state.settings;
    const today = this.store.getTodayCount();
    const goalPct = Math.min(100, Math.round((today / s.dailyGoal) * 100));
    const streak = this.store.getStreak();

    this.root.innerHTML = `
      <!-- Hero Banner -->
      <section class="bg-white rounded-3xl border border-amber-200/90 shadow-xs p-6 sm:p-7 mb-6 flex flex-col md:flex-row items-center justify-between gap-6">
        <div class="flex-1 text-center md:text-left">
          <div class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 mb-3">
            <span>🇪🇸</span>
            <span>스페인어–영어 4,000단어 · SRS 과학 암기</span>
          </div>
          <h2 class="text-2xl sm:text-3xl font-extrabold text-stone-900 tracking-tight mb-2">
            ¡Hola! 오늘도 카피바라와 스페인어 암기
          </h2>
          <p class="text-sm text-stone-600 leading-relaxed max-w-xl mb-4">
            품사 왜곡 없는 <strong>스페인어–영어 쌍</strong>, RAE 검수 <strong>명사 성별·관사</strong>, 망각곡선 기반 <strong>SM-2 간격 반복</strong>으로 4,000단어를 가장 효율적으로 정복해 보세요.
          </p>

          <!-- Daily Goal Progress -->
          <div class="bg-amber-50/70 rounded-2xl border border-amber-200/80 p-3.5 max-w-md mx-auto md:mx-0">
            <div class="flex items-center justify-between text-xs font-bold mb-1.5">
              <span class="text-stone-700">🔥 오늘 학습 목표 (${today} / ${s.dailyGoal}회 복습)</span>
              <span class="text-amber-700">${goalPct}% · ${streak}일 연속</span>
            </div>
            <div class="w-full h-2.5 bg-amber-200/60 rounded-full overflow-hidden">
              <div class="h-full bg-gradient-to-r from-amber-500 to-orange-500 rounded-full transition-all duration-500" style="width:${goalPct}%"></div>
            </div>
          </div>
        </div>

        <!-- Spanish Capybara Mascot -->
        <div class="w-32 h-32 shrink-0 capy-bob">
          <svg viewBox="0 0 120 120" class="w-full h-full drop-shadow-xs" xmlns="http://www.w3.org/2000/svg">
            <ellipse cx="60" cy="109" rx="40" ry="6.5" fill="#e7d7c5"/>
            <!-- Body -->
            <rect x="27" y="56" width="66" height="49" rx="24" fill="#c88a55" stroke="#4a2c18" stroke-width="3.2"/>
            <!-- Spanish Red/Gold Scarf -->
            <path d="M32 67 Q60 77 88 67 L85 77 Q60 87 35 77 Z" fill="#dc2626" stroke="#4a2c18" stroke-width="2.8"/>
            <path d="M34 71 Q60 80 86 71" fill="none" stroke="#facc15" stroke-width="3.2"/>
            <!-- Ears -->
            <ellipse cx="34" cy="39" rx="7.5" ry="9.5" fill="#9a5b32" stroke="#4a2c18" stroke-width="3"/>
            <ellipse cx="86" cy="39" rx="7.5" ry="9.5" fill="#9a5b32" stroke="#4a2c18" stroke-width="3"/>
            <!-- Head -->
            <rect x="27" y="32" width="66" height="44" rx="21" fill="#d39660" stroke="#4a2c18" stroke-width="3.2"/>
            <!-- Red Beret + Tangerine -->
            <ellipse cx="60" cy="27" rx="24" ry="8.5" fill="#dc2626" stroke="#4a2c18" stroke-width="2.6"/>
            <circle cx="60" cy="17" r="7.5" fill="#f97316" stroke="#4a2c18" stroke-width="2.4"/>
            <path d="M60 10 C63 6, 69 7, 67 11 C65 12, 62 11, 60 10 Z" fill="#22c55e" stroke="#4a2c18" stroke-width="1.8"/>
            <!-- Eyes & Blush -->
            <ellipse cx="45" cy="50" rx="3.2" ry="3.8" fill="#3b2110"/>
            <circle cx="44" cy="48.5" r="1.1" fill="#fff"/>
            <ellipse cx="75" cy="50" rx="3.2" ry="3.8" fill="#3b2110"/>
            <circle cx="74" cy="48.5" r="1.1" fill="#fff"/>
            <ellipse cx="37" cy="57" rx="4.5" ry="2.7" fill="#f4978e" opacity="0.8"/>
            <ellipse cx="83" cy="57" rx="4.5" ry="2.7" fill="#f4978e" opacity="0.8"/>
            <ellipse cx="60" cy="57" rx="10" ry="6.8" fill="#a8673a" stroke="#4a2c18" stroke-width="2"/>
            <path d="M56 61.5 Q60 65 64 61.5" fill="none" stroke="#4a2c18" stroke-width="2.2" stroke-linecap="round"/>
            <!-- Little Book -->
            <rect x="44" y="83" width="32" height="20" rx="4" fill="#fef3c7" stroke="#4a2c18" stroke-width="2.5"/>
            <line x1="60" y1="83" x2="60" y2="103" stroke="#4a2c18" stroke-width="2"/>
            <text x="52" y="96" font-size="9" font-weight="800" fill="#dc2626" text-anchor="middle">Ñ</text>
            <text x="68" y="96" font-size="8" font-weight="800" fill="#1d4ed8" text-anchor="middle">el</text>
          </svg>
        </div>
      </section>

      <!-- KPI Cards -->
      <section class="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6">
        <div class="bg-white rounded-2xl border border-amber-200/90 p-4 shadow-2xs">
          <p class="text-[11px] font-bold text-stone-400">오늘 복습 대기</p>
          <p class="text-2xl font-extrabold text-orange-600 mt-1">${sum.dueCount.toLocaleString()}</p>
          <p class="text-[11px] text-stone-500 mt-0.5">망각 직전 우선 복습</p>
        </div>
        <div class="bg-white rounded-2xl border border-amber-200/90 p-4 shadow-2xs">
          <p class="text-[11px] font-bold text-stone-400">암기 완료 (장기기억)</p>
          <p class="text-2xl font-extrabold text-emerald-600 mt-1">${sum.masteredCount.toLocaleString()}</p>
          <p class="text-[11px] text-stone-500 mt-0.5">복습 간격 14일 이상</p>
        </div>
        <div class="bg-white rounded-2xl border border-amber-200/90 p-4 shadow-2xs">
          <p class="text-[11px] font-bold text-stone-400">학습 중 / 오답 노트</p>
          <p class="text-2xl font-extrabold text-sky-600 mt-1">${sum.learningCount.toLocaleString()} <span class="text-sm text-rose-500">/ ${sum.difficultCount}</span></p>
          <p class="text-[11px] text-stone-500 mt-0.5">반복 정착 단계</p>
        </div>
        <div class="bg-white rounded-2xl border border-amber-200/90 p-4 shadow-2xs">
          <p class="text-[11px] font-bold text-stone-400">★ 즐겨찾기</p>
          <p class="text-2xl font-extrabold text-amber-600 mt-1">${sum.starredCount.toLocaleString()}</p>
          <p class="text-[11px] text-stone-500 mt-0.5">내가 저장한 핵심 어휘</p>
        </div>
      </section>

      <!-- Quick Start Cards -->
      <section class="mb-6">
        <h3 class="text-base font-extrabold text-stone-900 mb-3 flex items-center gap-2">
          <span>🚀</span> <span>바로 학습 시작하기</span>
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button type="button" data-quick="smart-fc" class="study-btn text-left bg-gradient-to-br from-amber-500 to-orange-500 text-white rounded-3xl p-5 shadow-sm hover:shadow-md">
            <div class="text-2xl mb-2">🃏</div>
            <p class="font-extrabold text-base mb-1">스마트 플래시카드</p>
            <p class="text-xs text-amber-50/90 leading-relaxed">복습 대기 + 새 단어 자동 배합 (SM-2 간격 반복)</p>
          </button>

          <button type="button" data-quick="quiz-beg" class="study-btn text-left bg-white hover:border-emerald-400 border border-amber-200/90 rounded-3xl p-5 shadow-2xs">
            <div class="text-2xl mb-2">⚡</div>
            <p class="font-extrabold text-base text-stone-900 mb-1">4지선다 스피드 퀴즈</p>
            <p class="text-xs text-stone-600 leading-relaxed">동일 품사 오답 보기로 진짜 실력 테스트</p>
          </button>

          <button type="button" data-quick="gender-tricky" class="study-btn text-left bg-white hover:border-rose-400 border border-amber-200/90 rounded-3xl p-5 shadow-2xs">
            <div class="text-2xl mb-2">⚧</div>
            <p class="font-extrabold text-base text-stone-900 mb-1">함정 명사 성별 특훈</p>
            <p class="text-xs text-stone-600 leading-relaxed">el problema · la mano · el agua 집중 훈련</p>
          </button>

          <button type="button" data-quick="typing-beg" class="study-btn text-left bg-white hover:border-violet-400 border border-amber-200/90 rounded-3xl p-5 shadow-2xs">
            <div class="text-2xl mb-2">⌨️</div>
            <p class="font-extrabold text-base text-stone-900 mb-1">철자·악센트 받아쓰기</p>
            <p class="text-xs text-stone-600 leading-relaxed">á é í ó ú ñ 원클릭 키패드로 완벽 철자 암기</p>
          </button>
        </div>
      </section>

      <!-- Level Progress + Settings -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section class="lg:col-span-2 bg-white rounded-3xl border border-amber-200/90 p-5 sm:p-6 shadow-2xs">
          <h3 class="text-base font-extrabold text-stone-900 mb-4">📈 난이도별 진도 현황</h3>
          <div class="space-y-4">
            ${['beginner', 'intermediate', 'advanced'].map((lvl) => {
              const info = DIFF_LABELS[lvl];
              const st = sum.byLevel[lvl];
              const studiedPct = st.total ? Math.round((st.studied / st.total) * 100) : 0;
              const masteredPct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
              const barColor = lvl === 'beginner' ? 'bg-emerald-500' : lvl === 'intermediate' ? 'bg-amber-500' : 'bg-rose-500';
              return `
                <div class="p-3.5 rounded-2xl bg-stone-50/80 border border-stone-200/70">
                  <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div class="flex items-center gap-2">
                      ${formatDiffBadge(lvl)}
                      <span class="text-xs font-bold text-stone-700">${st.studied.toLocaleString()} / ${st.total.toLocaleString()} 학습 (${studiedPct}%)</span>
                      ${st.due > 0 ? `<span class="text-[11px] font-bold text-orange-600">· 복습 ${st.due}</span>` : ''}
                    </div>
                    <button type="button" data-start-level="${lvl}" class="text-xs font-bold text-amber-700 hover:text-amber-900 underline underline-offset-2">
                      이 단계 학습 →
                    </button>
                  </div>
                  <div class="w-full h-2.5 bg-stone-200 rounded-full overflow-hidden relative">
                    <div class="h-full ${barColor} opacity-35 absolute left-0 top-0" style="width:${studiedPct}%"></div>
                    <div class="h-full ${barColor} absolute left-0 top-0" style="width:${masteredPct}%"></div>
                  </div>
                  <p class="text-[11px] text-stone-500 mt-1">완전 암기 ${st.mastered.toLocaleString()}단어 (${masteredPct}%)</p>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <section class="bg-white rounded-3xl border border-amber-200/90 p-5 sm:p-6 shadow-2xs flex flex-col justify-between gap-4">
          <div>
            <h3 class="text-base font-extrabold text-stone-900 mb-3">⚙️ 학습 환경 & 백업</h3>
            <div class="space-y-3 text-xs">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-stone-700">일일 목표 (복습 수)</span>
                <select id="setDailyGoal" class="font-bold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-1">
                  ${[10, 20, 30, 50, 100].map((n) => `<option value="${n}" ${s.dailyGoal === n ? 'selected' : ''}>${n}회</option>`).join('')}
                </select>
              </div>
              <div class="flex items-center justify-between">
                <span class="font-semibold text-stone-700">스페인어 발음 억양</span>
                <select id="setSpeechLang" class="font-bold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-1">
                  <option value="es-ES" ${s.speechLang === 'es-ES' ? 'selected' : ''}>스페인 (es-ES)</option>
                  <option value="es-MX" ${s.speechLang === 'es-MX' ? 'selected' : ''}>중남미 (es-MX)</option>
                </select>
              </div>
              <div class="flex items-center justify-between">
                <span class="font-semibold text-stone-700">발음 재생 속도</span>
                <select id="setSpeechRate" class="font-bold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-1">
                  <option value="0.75" ${s.speechRate === 0.75 ? 'selected' : ''}>느리게 (0.75x)</option>
                  <option value="0.95" ${s.speechRate === 0.95 ? 'selected' : ''}>보통 (0.95x)</option>
                  <option value="1.1" ${s.speechRate === 1.1 ? 'selected' : ''}>빠르게 (1.1x)</option>
                </select>
              </div>
              <label class="flex items-center justify-between cursor-pointer pt-1">
                <span class="font-semibold text-stone-700">카드/정답 시 자동 발음</span>
                <input type="checkbox" id="setAutoSpeak" ${s.autoSpeak ? 'checked' : ''} class="accent-amber-600 w-4 h-4" />
              </label>
            </div>
          </div>

          <div class="pt-3 border-t border-stone-100 space-y-2">
            <div class="grid grid-cols-2 gap-2">
              <button type="button" id="btnExportProgress" class="study-btn px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold">
                💾 진도 백업
              </button>
              <label class="study-btn px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold text-center cursor-pointer">
                📂 진도 복원
                <input type="file" id="inputImportProgress" accept="application/json" class="hidden" />
              </label>
            </div>
            <button type="button" id="btnResetProgress" class="w-full px-3 py-1.5 rounded-xl text-[11px] font-semibold text-rose-600 hover:bg-rose-50 transition">
              학습 기록 전체 초기화
            </button>
          </div>
        </section>
      </div>
    `;

    // Bind Dashboard actions
    this.root.querySelector('[data-quick="smart-fc"]')?.addEventListener('click', () => {
      this.filters = { ...this.filters, difficulty: 'all', pos: 'all', gender: 'all', scope: 'smart' };
      this.switchTab('flashcard', { autoStart: true });
    });
    this.root.querySelector('[data-quick="quiz-beg"]')?.addEventListener('click', () => {
      this.filters = { ...this.filters, difficulty: 'beginner', pos: 'all', gender: 'all', scope: 'smart' };
      this.switchTab('quiz', { autoStart: true });
    });
    this.root.querySelector('[data-quick="gender-tricky"]')?.addEventListener('click', () => {
      this.filters = { ...this.filters, difficulty: 'all', pos: 'noun', gender: 'all', scope: 'smart', trickyOnly: true };
      this.switchTab('gender', { autoStart: true });
    });
    this.root.querySelector('[data-quick="typing-beg"]')?.addEventListener('click', () => {
      this.filters = { ...this.filters, difficulty: 'beginner', pos: 'all', gender: 'all', scope: 'smart' };
      this.switchTab('typing', { autoStart: true });
    });

    this.root.querySelectorAll('[data-start-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filters = { ...this.filters, difficulty: btn.getAttribute('data-start-level'), pos: 'all', gender: 'all', scope: 'smart' };
        this.switchTab('flashcard', { autoStart: true });
      });
    });

    this.root.querySelector('#setDailyGoal')?.addEventListener('change', (e) => {
      this.store.updateSettings({ dailyGoal: Number(e.target.value) });
      this.updateHeaderBadges();
      this.render();
    });
    this.root.querySelector('#setSpeechLang')?.addEventListener('change', (e) => {
      this.store.updateSettings({ speechLang: e.target.value });
      speaker.speak('¡Hola! Buenos días', { lang: e.target.value, rate: this.store.state.settings.speechRate });
    });
    this.root.querySelector('#setSpeechRate')?.addEventListener('change', (e) => {
      this.store.updateSettings({ speechRate: Number(e.target.value) });
      speaker.speak('el problema, la mano, el agua', { lang: this.store.state.settings.speechLang, rate: Number(e.target.value) });
    });
    this.root.querySelector('#setAutoSpeak')?.addEventListener('change', (e) => {
      this.store.updateSettings({ autoSpeak: e.target.checked });
    });

    this.root.querySelector('#btnExportProgress')?.addEventListener('click', () => {
      const blob = new Blob([this.store.exportJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `capy_espanol_voca_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast('🍊 학습 기록 백업 파일이 다운로드되었습니다!');
    });

    this.root.querySelector('#inputImportProgress')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        this.store.importJSON(text);
        this.updateHeaderBadges();
        this.showToast('🍊 학습 기록을 성공적으로 복원했습니다!');
        this.render();
      } catch (err) {
        this.showToast(`복원 실패: ${err.message}`);
      }
    });

    this.root.querySelector('#btnResetProgress')?.addEventListener('click', () => {
      if (confirm('정말로 모든 암기 진도와 즐겨찾기를 초기화할까요?')) {
        this.store.resetAll();
        this.updateHeaderBadges();
        this.showToast('학습 기록이 초기화되었습니다.');
        this.render();
      }
    });
  }

  // ==================== FLASHCARD VIEW ====================
  renderFlashcardView() {
    const s = this.store.state.settings;
    const filterHtml = this.renderFilterBar({ showPos: true, showGender: true, onRestart: 'flashcard' });

    if (!this.fc.queue.length) {
      this.root.innerHTML = filterHtml + this.renderEmptyPool('flashcard');
      this.bindFilterEvents('flashcard');
      return;
    }

    if (this.fc.done) {
      const againList = Array.from(this.fc.againIds);
      this.root.innerHTML = filterHtml + `
        <section class="bg-white rounded-3xl border border-amber-200 p-8 text-center max-w-lg mx-auto animate-pop shadow-sm">
          <div class="text-5xl mb-3">🍊🎉</div>
          <h3 class="text-xl font-extrabold text-stone-900 mb-1">플래시카드 세션 완료!</h3>
          <p class="text-sm text-stone-600 mb-5">총 <strong>${this.fc.reviewed}회</strong> 복습을 마쳤어요. 뇌의 장기기억 회로가 더 단단해졌습니다!</p>
          <div class="flex flex-wrap justify-center gap-2.5">
            ${againList.length ? `
              <button type="button" id="btnRetryAgainFc" class="study-btn px-4 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold">
                헷갈린 ${againList.length}단어만 다시 복습
              </button>` : ''}
            <button type="button" id="btnNewFc" class="study-btn px-5 py-2.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold">
              다음 세트 계속하기 →
            </button>
          </div>
        </section>
      `;
      this.bindFilterEvents('flashcard');
      this.root.querySelector('#btnRetryAgainFc')?.addEventListener('click', () => {
        this.startFlashcards(againList);
        this.render();
      });
      this.root.querySelector('#btnNewFc')?.addEventListener('click', () => {
        this.startFlashcards();
        this.render();
      });
      return;
    }

    const cur = this.fc.queue[this.fc.index];
    const pct = Math.round(((this.fc.index) / this.fc.queue.length) * 100);
    const isStar = this.store.isStarred(cur.id);
    const dirEsEn = s.direction === 'es-en';
    const showArtFront = !s.hideArticleOnFront && cur.pos === 'noun' && cur.article;
    const reason = genderHintReason(cur);

    const frontMain = dirEsEn
      ? `${showArtFront ? `<span class="text-stone-400 font-semibold mr-1.5">${esc(cur.article)}</span>` : ''}${esc(cur.spanish)}`
      : esc(cur.english);
    const backMain = dirEsEn
      ? esc(cur.english)
      : `${cur.pos === 'noun' && cur.article ? `<span class="text-stone-400 font-semibold mr-1.5">${esc(cur.article)}</span>` : ''}${esc(cur.spanish)}`;

    this.root.innerHTML = filterHtml + `
      <!-- Mode Sub-controls -->
      <div class="max-w-2xl mx-auto">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="flex items-center gap-2">
            <button type="button" id="btnToggleDir" class="px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-stone-700 hover:bg-amber-50">
              ${dirEsEn ? '🇪🇸 ES → 🇬🇧 EN' : '🇬🇧 EN → 🇪🇸 ES'}
            </button>
            <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-stone-700 cursor-pointer">
              <input type="checkbox" id="chkHideArt" ${s.hideArticleOnFront ? 'checked' : ''} class="accent-amber-600" />
              <span>앞면 관사 숨기기</span>
            </label>
          </div>
          <span class="text-xs font-extrabold text-stone-600">${this.fc.index + 1} / ${this.fc.queue.length}</span>
        </div>

        <!-- Progress bar -->
        <div class="w-full h-2 bg-amber-200/60 rounded-full overflow-hidden mb-4">
          <div class="h-full bg-amber-500 rounded-full transition-all duration-300" style="width:${pct}%"></div>
        </div>

        <!-- 3D Flip Card -->
        <div class="flashcard-scene mb-5">
          <div id="fcCard" class="flashcard-inner ${this.fc.flipped ? 'is-flipped' : ''}">
            <!-- FRONT -->
            <div class="flashcard-face bg-white rounded-3xl border-2 border-amber-200/90 shadow-sm p-6 sm:p-8">
              <div class="flex items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${formatDiffBadge(cur.difficulty)}
                  ${formatPosBadge(cur.pos)}
                  ${!s.hideArticleOnFront && dirEsEn ? formatGenderBadge(cur) : ''}
                </div>
                <div class="flex items-center gap-1.5">
                  <button type="button" data-speak-cur title="발음 듣기 (R)" class="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition">🔊</button>
                  <button type="button" data-star-cur title="즐겨찾기 (S)" class="p-2 rounded-xl border transition ${isStar ? 'bg-amber-400 text-white border-amber-500' : 'bg-stone-50 text-stone-400 border-stone-200 hover:text-amber-500'}">★</button>
                </div>
              </div>

              <div class="text-center my-8">
                <p class="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">${dirEsEn ? 'Spanish' : 'English'}</p>
                <div class="font-es text-3xl sm:text-5xl font-extrabold text-stone-900 tracking-tight break-words">${frontMain}</div>
                ${dirEsEn && cur.pos === 'noun' && s.hideArticleOnFront ? `
                  <p class="text-xs text-stone-400 mt-3">💡 관사(el / la)와 뜻을 함께 떠올려 보세요</p>
                ` : ''}
              </div>

              <div class="text-center text-xs text-stone-400 font-semibold">
                카드를 클릭하거나 <span class="kbd">Space</span> 를 눌러 정답 확인
              </div>
            </div>

            <!-- BACK -->
            <div class="flashcard-face flashcard-back bg-gradient-to-b from-white to-amber-50/50 rounded-3xl border-2 border-amber-400 shadow-md p-6 sm:p-8">
              <div class="flex items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${formatDiffBadge(cur.difficulty)}
                  ${formatPosBadge(cur.pos)}
                  ${formatGenderBadge(cur)}
                </div>
                <div class="flex items-center gap-1.5">
                  <button type="button" data-speak-cur title="발음 듣기 (R)" class="p-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 transition">🔊</button>
                  <button type="button" data-star-cur title="즐겨찾기 (S)" class="p-2 rounded-xl border transition ${isStar ? 'bg-amber-400 text-white border-amber-500' : 'bg-white text-stone-400 border-stone-200 hover:text-amber-500'}">★</button>
                </div>
              </div>

              <div class="text-center my-6">
                <p class="font-es text-lg sm:text-xl font-bold text-stone-500 mb-2">
                  ${cur.pos === 'noun' && cur.article ? `<span class="text-amber-700">${esc(cur.article)}</span> ` : ''}${esc(cur.spanish)}
                </p>
                <div class="font-es text-2xl sm:text-4xl font-extrabold text-stone-900 tracking-tight break-words">
                  ${backMain}
                </div>
                ${reason ? `
                  <div class="mt-4 inline-block px-3.5 py-2 rounded-2xl bg-amber-100/80 border border-amber-300/80 text-xs font-semibold text-amber-950">
                    💡 ${esc(reason)}
                  </div>` : ''}
              </div>

              <div class="text-center text-[11px] text-stone-400 font-semibold">
                기억난 정도를 선택하면 다음 복습일이 자동 계산됩니다
              </div>
            </div>
          </div>
        </div>

        <!-- Rating Buttons -->
        ${this.fc.flipped ? `
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-pop">
            <button type="button" data-rate="1" class="study-btn p-3 rounded-2xl bg-rose-50 hover:bg-rose-100 border-2 border-rose-200 text-rose-800">
              <div class="flex items-center justify-center gap-1.5 font-extrabold text-sm"><span class="kbd">1</span> 다시</div>
              <div class="text-[11px] text-rose-600 mt-0.5">${this.store.previewInterval(cur.id, 1)}</div>
            </button>
            <button type="button" data-rate="2" class="study-btn p-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border-2 border-amber-200 text-amber-900">
              <div class="flex items-center justify-center gap-1.5 font-extrabold text-sm"><span class="kbd">2</span> 어려움</div>
              <div class="text-[11px] text-amber-700 mt-0.5">${this.store.previewInterval(cur.id, 2)}</div>
            </button>
            <button type="button" data-rate="3" class="study-btn p-3 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border-2 border-emerald-200 text-emerald-900">
              <div class="flex items-center justify-center gap-1.5 font-extrabold text-sm"><span class="kbd">3</span> 알겠음</div>
              <div class="text-[11px] text-emerald-700 mt-0.5">${this.store.previewInterval(cur.id, 3)}</div>
            </button>
            <button type="button" data-rate="4" class="study-btn p-3 rounded-2xl bg-sky-50 hover:bg-sky-100 border-2 border-sky-200 text-sky-900">
              <div class="flex items-center justify-center gap-1.5 font-extrabold text-sm"><span class="kbd">4</span> 완벽함</div>
              <div class="text-[11px] text-sky-700 mt-0.5">${this.store.previewInterval(cur.id, 4)}</div>
            </button>
          </div>
        ` : `
          <button type="button" id="btnRevealFc" class="study-btn w-full py-3.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-extrabold shadow-xs">
            정답 확인하기 <span class="ml-1.5 text-stone-400 text-xs font-normal">(Space)</span>
          </button>
        `}
      </div>
    `;

    this.bindFilterEvents('flashcard');
    this.root.querySelector('#btnToggleDir')?.addEventListener('click', () => {
      this.store.updateSettings({ direction: dirEsEn ? 'en-es' : 'es-en' });
      this.fc.flipped = false;
      this.render();
    });
    this.root.querySelector('#chkHideArt')?.addEventListener('change', (e) => {
      this.store.updateSettings({ hideArticleOnFront: e.target.checked });
      this.render();
    });
    this.root.querySelector('#fcCard')?.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      this.flipFlashcard();
    });
    this.root.querySelector('#btnRevealFc')?.addEventListener('click', () => this.flipFlashcard());
    this.root.querySelectorAll('[data-speak-cur]').forEach((b) =>
      b.addEventListener('click', (e) => { e.stopPropagation(); speakWord(cur, this.store.state.settings); })
    );
    this.root.querySelectorAll('[data-star-cur]').forEach((b) =>
      b.addEventListener('click', (e) => { e.stopPropagation(); this.toggleCurrentStar(cur.id); })
    );
    this.root.querySelectorAll('[data-rate]').forEach((b) =>
      b.addEventListener('click', () => this.rateFlashcard(Number(b.getAttribute('data-rate'))))
    );
  }

  // ==================== 4-CHOICE QUIZ VIEW ====================
  renderQuizView() {
    const s = this.store.state.settings;
    const filterHtml = this.renderFilterBar({ showPos: true, showGender: true, onRestart: 'quiz' });

    if (!this.quiz.queue.length) {
      this.root.innerHTML = filterHtml + this.renderEmptyPool('quiz');
      this.bindFilterEvents('quiz');
      return;
    }

    if (this.quiz.done) {
      const acc = Math.round((this.quiz.score / this.quiz.queue.length) * 100);
      this.root.innerHTML = filterHtml + `
        <section class="bg-white rounded-3xl border border-amber-200 p-8 text-center max-w-lg mx-auto animate-pop shadow-sm">
          <div class="text-5xl mb-3">${acc >= 80 ? '🏆🍊' : '💪🍊'}</div>
          <h3 class="text-xl font-extrabold text-stone-900 mb-1">퀴즈 완료! ${this.quiz.score} / ${this.quiz.queue.length} (${acc}%)</h3>
          <p class="text-sm text-stone-600 mb-5">최고 연속 정답 <strong>${this.quiz.bestCombo}콤보</strong> · 틀린 단어는 자동으로 오답 복습에 등록되었어요.</p>
          <div class="flex flex-wrap justify-center gap-2.5">
            ${this.quiz.wrongIds.length ? `
              <button type="button" id="btnRetryWrongQuiz" class="study-btn px-4 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold">
                오답 ${this.quiz.wrongIds.length}단어 다시 풀기
              </button>` : ''}
            <button type="button" id="btnNewQuiz" class="study-btn px-5 py-2.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold">
              새 퀴즈 시작 →
            </button>
          </div>
        </section>
      `;
      this.bindFilterEvents('quiz');
      this.root.querySelector('#btnRetryWrongQuiz')?.addEventListener('click', () => {
        this.startQuiz(this.quiz.wrongIds);
        this.render();
      });
      this.root.querySelector('#btnNewQuiz')?.addEventListener('click', () => {
        this.startQuiz();
        this.render();
      });
      return;
    }

    const cur = this.quiz.queue[this.quiz.index];
    const dirEsEn = s.direction === 'es-en';
    const pct = Math.round((this.quiz.index / this.quiz.queue.length) * 100);
    const isAnswered = this.quiz.answered !== null;

    this.root.innerHTML = filterHtml + `
      <div class="max-w-2xl mx-auto">
        <div class="flex items-center justify-between gap-2 mb-3">
          <button type="button" id="btnQuizDir" class="px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-stone-700 hover:bg-amber-50">
            ${dirEsEn ? '🇪🇸 ES → 🇬🇧 EN' : '🇬🇧 EN → 🇪🇸 ES'}
          </button>
          <div class="flex items-center gap-3 text-xs font-extrabold">
            <span class="text-emerald-700">정답 ${this.quiz.score}</span>
            ${this.quiz.combo >= 2 ? `<span class="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">🔥 ${this.quiz.combo} 콤보</span>` : ''}
            <span class="text-stone-500">${this.quiz.index + 1} / ${this.quiz.queue.length}</span>
          </div>
        </div>

        <div class="w-full h-2 bg-amber-200/60 rounded-full overflow-hidden mb-4">
          <div class="h-full bg-emerald-500 rounded-full transition-all duration-300" style="width:${pct}%"></div>
        </div>

        <div class="bg-white rounded-3xl border-2 border-amber-200/90 p-6 sm:p-8 mb-4 shadow-2xs text-center">
          <div class="flex items-center justify-between mb-4">
            <div class="flex flex-wrap items-center gap-1.5">
              ${formatDiffBadge(cur.difficulty)}
              ${formatPosBadge(cur.pos)}
              ${isAnswered ? formatGenderBadge(cur) : ''}
            </div>
            <button type="button" id="btnQuizSpeak" class="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900">🔊</button>
          </div>
          <p class="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">${dirEsEn ? '이 스페인어 단어의 뜻은?' : '이 뜻에 해당하는 스페인어 단어는?'}</p>
          <div class="font-es text-3xl sm:text-4xl font-extrabold text-stone-900 my-4 break-words">
            ${dirEsEn ? `${cur.pos === 'noun' && cur.article ? `<span class="text-amber-700 font-semibold mr-1">${esc(cur.article)}</span>` : ''}${esc(cur.spanish)}` : esc(cur.english)}
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          ${this.quiz.options.map((opt, idx) => {
            let cls = 'bg-white hover:bg-amber-50/70 border-amber-200/90 text-stone-800';
            if (isAnswered) {
              if (opt.id === cur.id) cls = 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-2 ring-emerald-200';
              else if (opt.id === this.quiz.answered) cls = 'bg-rose-50 border-rose-400 text-rose-900 animate-shake';
              else cls = 'bg-stone-50 border-stone-200 text-stone-400';
            }
            const label = dirEsEn
              ? esc(opt.english)
              : `${opt.pos === 'noun' && opt.article ? `<span class="opacity-65 mr-1">${esc(opt.article)}</span>` : ''}${esc(opt.spanish)}`;
            return `
              <button type="button" data-quiz-opt="${opt.id}" ${isAnswered ? 'disabled' : ''}
                class="study-btn text-left p-4 rounded-2xl border-2 font-es font-bold text-sm sm:text-base flex items-center gap-3 ${cls}">
                <span class="kbd shrink-0">${idx + 1}</span>
                <span class="break-words">${label}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${isAnswered ? `
          <div class="flex items-center justify-between gap-3 bg-white rounded-2xl border border-amber-200 p-3.5 animate-pop">
            <div class="text-xs font-bold ${this.quiz.answered === cur.id ? 'text-emerald-700' : 'text-rose-700'}">
              ${this.quiz.answered === cur.id ? '✅ 정확합니다!' : `❌ 정답: ${cur.article ? cur.article + ' ' : ''}${cur.spanish} = ${cur.english}`}
            </div>
            <button type="button" id="btnNextQuiz" class="study-btn shrink-0 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold">
              다음 문제 (Enter) →
            </button>
          </div>
        ` : ''}
      </div>
    `;

    this.bindFilterEvents('quiz');
    this.root.querySelector('#btnQuizDir')?.addEventListener('click', () => {
      this.store.updateSettings({ direction: dirEsEn ? 'en-es' : 'es-en' });
      this.render();
    });
    this.root.querySelector('#btnQuizSpeak')?.addEventListener('click', () => speakWord(cur, s));
    this.root.querySelectorAll('[data-quiz-opt]').forEach((b) =>
      b.addEventListener('click', () => this.answerQuiz(Number(b.getAttribute('data-quiz-opt'))))
    );
    this.root.querySelector('#btnNextQuiz')?.addEventListener('click', () => this.nextQuiz());
  }

  // ==================== GENDER BLITZ VIEW ====================
  renderGenderView() {
    const filterHtml = this.renderFilterBar({ showPos: false, showGender: false, showTrickyToggle: true, onRestart: 'gender' });

    if (!this.gb.queue.length) {
      this.root.innerHTML = filterHtml + this.renderEmptyPool('gender');
      this.bindFilterEvents('gender');
      return;
    }

    if (this.gb.done) {
      const acc = Math.round((this.gb.score / this.gb.queue.length) * 100);
      this.root.innerHTML = filterHtml + `
        <section class="bg-white rounded-3xl border border-amber-200 p-8 text-center max-w-lg mx-auto animate-pop shadow-sm">
          <div class="text-5xl mb-3">⚧🍊</div>
          <h3 class="text-xl font-extrabold text-stone-900 mb-1">명사 성별 특훈 완료! ${this.gb.score} / ${this.gb.queue.length} (${acc}%)</h3>
          <p class="text-sm text-stone-600 mb-5">최고 연속 정답 <strong>${this.gb.bestCombo}콤보</strong>! 스페인어 관사 감각이 올라가고 있어요.</p>
          <div class="flex flex-wrap justify-center gap-2.5">
            ${this.gb.wrongIds.length ? `
              <button type="button" id="btnRetryWrongGb" class="study-btn px-4 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold">
                틀린 ${this.gb.wrongIds.length}명사 다시 훈련
              </button>` : ''}
            <button type="button" id="btnNewGb" class="study-btn px-5 py-2.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold">
              다음 세트 시작 →
            </button>
          </div>
        </section>
      `;
      this.bindFilterEvents('gender');
      this.root.querySelector('#btnRetryWrongGb')?.addEventListener('click', () => {
        this.startGenderBlitz(this.gb.wrongIds);
        this.render();
      });
      this.root.querySelector('#btnNewGb')?.addEventListener('click', () => {
        this.startGenderBlitz();
        this.render();
      });
      return;
    }

    const cur = this.gb.queue[this.gb.index];
    const pct = Math.round((this.gb.index / this.gb.queue.length) * 100);
    const isAnswered = this.gb.answered !== null;
    const isRight = this.gb.answered === cur.gender;
    const reason = genderHintReason(cur);

    this.root.innerHTML = filterHtml + `
      <div class="max-w-xl mx-auto">
        <div class="flex items-center justify-between text-xs font-extrabold mb-2">
          <span class="text-stone-600">⚧ 명사 성별을 고르세요 (${this.filters.trickyOnly ? '🔥 함정 명사 집중' : '전체 명사'})</span>
          <div class="flex items-center gap-2.5">
            <span class="text-emerald-700">정답 ${this.gb.score}</span>
            ${this.gb.combo >= 2 ? `<span class="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">🔥 ${this.gb.combo}</span>` : ''}
            <span class="text-stone-500">${this.gb.index + 1} / ${this.gb.queue.length}</span>
          </div>
        </div>

        <div class="w-full h-2 bg-amber-200/60 rounded-full overflow-hidden mb-4">
          <div class="h-full bg-rose-500 rounded-full transition-all duration-300" style="width:${pct}%"></div>
        </div>

        <div class="bg-white rounded-3xl border-2 border-amber-200/90 p-7 sm:p-9 text-center mb-5 shadow-2xs">
          <div class="flex items-center justify-between mb-4">
            ${formatDiffBadge(cur.difficulty)}
            <button type="button" id="btnGbSpeak" class="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900">🔊</button>
          </div>
          <div class="font-es text-4xl sm:text-5xl font-extrabold text-stone-900 mb-2">
            ${isAnswered ? `<span class="${cur.gender === 'masculine' ? 'text-blue-600' : cur.gender === 'feminine' ? 'text-rose-600' : 'text-violet-600'} mr-2">${esc(cur.article)}</span>` : `<span class="text-stone-300 mr-2">___</span>`}${esc(cur.spanish)}
          </div>
          <p class="font-es text-base font-semibold text-stone-500">${esc(cur.english)}</p>
        </div>

        <div class="grid grid-cols-3 gap-3 mb-4">
          ${[
            { key: 'masculine', kbd: '1', title: 'el (남성)', sub: 'masculine', idle: 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-800' },
            { key: 'feminine', kbd: '2', title: 'la (여성)', sub: 'feminine', idle: 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-800' },
            { key: 'masculine/feminine', kbd: '3', title: 'el/la (공통)', sub: 'common', idle: 'bg-violet-50 hover:bg-violet-100 border-violet-200 text-violet-800' },
          ].map((btn) => {
            let cls = btn.idle;
            if (isAnswered) {
              if (btn.key === cur.gender) cls = 'bg-emerald-500 border-emerald-600 text-white shadow-sm';
              else if (btn.key === this.gb.answered) cls = 'bg-rose-200 border-rose-500 text-rose-900 animate-shake';
              else cls = 'bg-stone-100 border-stone-200 text-stone-400';
            }
            return `
              <button type="button" data-gb-choice="${btn.key}" ${isAnswered ? 'disabled' : ''}
                class="study-btn p-4 rounded-2xl border-2 text-center ${cls}">
                <div class="text-sm sm:text-base font-extrabold">${btn.title}</div>
                <div class="text-[11px] opacity-80 mt-0.5 flex items-center justify-center gap-1"><span class="kbd">${btn.kbd}</span> ${btn.sub}</div>
              </button>
            `;
          }).join('')}
        </div>

        ${isAnswered ? `
          <div class="bg-white rounded-2xl border ${isRight ? 'border-emerald-300' : 'border-rose-300'} p-4 animate-pop">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-sm font-extrabold ${isRight ? 'text-emerald-700' : 'text-rose-700'}">
                  ${isRight ? '✅ 정답!' : '❌ 오답!'} ${esc(cur.article)} ${esc(cur.spanish)} (${cur.gender === 'masculine' ? '남성' : cur.gender === 'feminine' ? '여성' : '남녀공통'})
                </p>
                ${reason ? `<p class="text-xs text-stone-600 mt-1">💡 ${esc(reason)}</p>` : ''}
              </div>
              <button type="button" id="btnNextGb" class="study-btn shrink-0 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold">
                다음 (Enter) →
              </button>
            </div>
          </div>
        ` : ''}
      </div>
    `;

    this.bindFilterEvents('gender');
    this.root.querySelector('#btnGbSpeak')?.addEventListener('click', () => speakWord(cur, this.store.state.settings));
    this.root.querySelectorAll('[data-gb-choice]').forEach((b) =>
      b.addEventListener('click', () => this.answerGender(b.getAttribute('data-gb-choice')))
    );
    this.root.querySelector('#btnNextGb')?.addEventListener('click', () => this.nextGender());
  }

  // ==================== TYPING RECALL VIEW ====================
  renderTypingView() {
    const filterHtml = this.renderFilterBar({ showPos: true, showGender: true, onRestart: 'typing' });

    if (!this.typing.queue.length) {
      this.root.innerHTML = filterHtml + this.renderEmptyPool('typing');
      this.bindFilterEvents('typing');
      return;
    }

    if (this.typing.done) {
      const acc = Math.round((this.typing.score / this.typing.queue.length) * 100);
      this.root.innerHTML = filterHtml + `
        <section class="bg-white rounded-3xl border border-amber-200 p-8 text-center max-w-lg mx-auto animate-pop shadow-sm">
          <div class="text-5xl mb-3">⌨️🍊</div>
          <h3 class="text-xl font-extrabold text-stone-900 mb-1">받아쓰기 완료! ${this.typing.score} / ${this.typing.queue.length} (${acc}%)</h3>
          <p class="text-sm text-stone-600 mb-5">직접 타이핑하며 악센트까지 확인한 단어는 훨씬 오래 기억됩니다.</p>
          <div class="flex flex-wrap justify-center gap-2.5">
            ${this.typing.wrongIds.length ? `
              <button type="button" id="btnRetryWrongTyping" class="study-btn px-4 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold">
                틀린 ${this.typing.wrongIds.length}단어 다시 쓰기
              </button>` : ''}
            <button type="button" id="btnNewTyping" class="study-btn px-5 py-2.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold">
              새 세트 시작 →
            </button>
          </div>
        </section>
      `;
      this.bindFilterEvents('typing');
      this.root.querySelector('#btnRetryWrongTyping')?.addEventListener('click', () => {
        this.startTyping(this.typing.wrongIds);
        this.render();
      });
      this.root.querySelector('#btnNewTyping')?.addEventListener('click', () => {
        this.startTyping();
        this.render();
      });
      return;
    }

    const cur = this.typing.queue[this.typing.index];
    const pct = Math.round((this.typing.index / this.typing.queue.length) * 100);
    const doneCard = this.typing.status === 'exact' || this.typing.status === 'wrong';

    // Build progressive hint
    const hintText = this.typing.hintLevel > 0
      ? cur.spanish.split('').map((ch, i) => (i < this.typing.hintLevel ? ch : '_')).join(' ')
      : '';

    this.root.innerHTML = filterHtml + `
      <div class="max-w-xl mx-auto">
        <div class="flex items-center justify-between text-xs font-extrabold mb-2">
          <label class="inline-flex items-center gap-1.5 text-stone-600 cursor-pointer">
            <input type="checkbox" id="chkTypingGender" ${this.typing.showGenderHint ? 'checked' : ''} class="accent-amber-600" />
            <span>명사 성별 힌트 표시</span>
          </label>
          <span class="text-stone-500">정답 ${this.typing.score} · ${this.typing.index + 1} / ${this.typing.queue.length}</span>
        </div>

        <div class="w-full h-2 bg-amber-200/60 rounded-full overflow-hidden mb-4">
          <div class="h-full bg-violet-500 rounded-full transition-all duration-300" style="width:${pct}%"></div>
        </div>

        <div class="bg-white rounded-3xl border-2 border-amber-200/90 p-6 sm:p-8 shadow-2xs">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div class="flex flex-wrap items-center gap-1.5">
              ${formatDiffBadge(cur.difficulty)}
              ${formatPosBadge(cur.pos)}
              ${this.typing.showGenderHint ? formatGenderBadge(cur) : ''}
            </div>
            <button type="button" id="btnTypingSpeak" class="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-bold text-amber-900">
              🔊 발음 힌트
            </button>
          </div>

          <div class="text-center my-5">
            <p class="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-1.5">영어 뜻에 맞는 스페인어 단어를 입력하세요</p>
            <div class="font-es text-2xl sm:text-3xl font-extrabold text-stone-900">${esc(cur.english)}</div>
            ${hintText ? `<p class="font-es text-lg font-bold tracking-widest text-amber-700 mt-3">${esc(hintText)} <span class="text-xs font-normal text-stone-400">(${cur.spanish.length}글자)</span></p>` : ''}
          </div>

          <form id="typingForm" class="space-y-3">
            <input id="typingInput" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
              placeholder="스페인어 원형 입력 (예: hablar, agua)..."
              ${doneCard ? 'disabled' : ''}
              class="font-es w-full text-center text-xl font-bold px-4 py-3.5 rounded-2xl border-2 border-amber-200 focus:border-amber-500 focus:outline-none bg-stone-50 focus:bg-white transition" />

            <!-- Spanish Accent Keypad -->
            <div class="flex flex-wrap items-center justify-center gap-1.5">
              ${ACCENT_CHARS.map((ch) => `
                <button type="button" data-accent="${ch}" ${doneCard ? 'disabled' : ''}
                  class="study-btn w-9 h-9 rounded-xl bg-amber-50 hover:bg-amber-200 border border-amber-300 font-es font-extrabold text-stone-800 text-base">
                  ${ch}
                </button>
              `).join('')}
            </div>

            ${!doneCard ? `
              <div class="flex items-center gap-2 pt-1">
                <button type="button" id="btnTypingHint" class="study-btn px-4 py-3 rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold">
                  💡 글자 힌트
                </button>
                <button type="submit" class="study-btn flex-1 py-3 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-extrabold">
                  정답 확인 (Enter)
                </button>
              </div>
            ` : ''}
          </form>

          ${this.typing.status === 'accent' ? `
            <div class="mt-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900 animate-pop">
              ⚠️ 철자는 맞았지만 악센트(tilde)를 확인해 주세요! 위 키패드로 다시 입력하거나 <button type="button" id="btnAcceptAccent" class="underline text-amber-800 ml-1">정답 보기</button>
            </div>
          ` : ''}

          ${doneCard ? `
            <div class="mt-4 p-4 rounded-2xl border ${this.typing.status === 'exact' ? 'bg-emerald-50 border-emerald-300' : 'bg-rose-50 border-rose-300'} flex items-center justify-between gap-3 animate-pop">
              <div>
                <p class="text-sm font-extrabold ${this.typing.status === 'exact' ? 'text-emerald-800' : 'text-rose-800'}">
                  ${this.typing.status === 'exact' ? '✅ 완벽해요!' : '❌ 정답 확인'}
                </p>
                <p class="font-es text-base font-extrabold text-stone-900 mt-0.5">
                  ${cur.article ? `${esc(cur.article)} ` : ''}${esc(cur.spanish)}
                </p>
              </div>
              <button type="button" id="btnNextTyping" class="study-btn shrink-0 px-4 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-bold">
                다음 단어 (Enter) →
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    this.bindFilterEvents('typing');
    const inp = this.root.querySelector('#typingInput');
    if (inp && !doneCard) inp.focus();

    this.root.querySelector('#chkTypingGender')?.addEventListener('change', (e) => {
      this.typing.showGenderHint = e.target.checked;
      this.render();
    });
    this.root.querySelector('#btnTypingSpeak')?.addEventListener('click', () => speakWord(cur, this.store.state.settings));
    this.root.querySelector('#btnTypingHint')?.addEventListener('click', () => {
      this.typing.hintLevel = Math.min(cur.spanish.length, this.typing.hintLevel + 1);
      this.render();
    });
    this.root.querySelectorAll('[data-accent]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!inp) return;
        const ch = b.getAttribute('data-accent');
        const start = inp.selectionStart ?? inp.value.length;
        const end = inp.selectionEnd ?? inp.value.length;
        inp.value = inp.value.slice(0, start) + ch + inp.value.slice(end);
        inp.focus();
        inp.setSelectionRange(start + ch.length, start + ch.length);
      });
    });
    this.root.querySelector('#typingForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!doneCard) this.checkTyping(inp?.value || '');
    });
    this.root.querySelector('#btnAcceptAccent')?.addEventListener('click', () => {
      this.typing.status = 'wrong';
      this.typing.wrongIds.push(cur.id);
      this.store.review(cur.id, 2);
      this.render();
    });
    const nextBtn = this.root.querySelector('#btnNextTyping');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => this.nextTyping());
      nextBtn.focus();
    }
  }

  // ==================== WORDBOOK EXPLORER ====================
  renderWordbookView() {
    const f = this.filters;
    const wb = this.wb;
    const q = stripAccents(wb.query.trim());
    const now = Date.now();

    let list = this.words.filter((w) => {
      if (f.difficulty !== 'all' && w.difficulty !== f.difficulty) return false;
      if (f.pos !== 'all') {
        if (f.pos === 'other') { if (!OTHER_POS.has(w.pos)) return false; }
        else if (w.pos !== f.pos) return false;
      }
      if (f.gender !== 'all' && (w.pos !== 'noun' || w.gender !== f.gender)) return false;

      if (wb.status !== 'all') {
        const st = this.store.getStatus(w.id, now);
        const c = this.store.getCard(w.id);
        if (wb.status === 'starred' && !this.store.isStarred(w.id)) return false;
        if (wb.status === 'difficult' && !(c && (c.wrong >= 1 || c.lapses >= 1))) return false;
        if (['new', 'due', 'learning', 'mastered'].includes(wb.status) && st !== wb.status) return false;
      }

      if (q) {
        return stripAccents(w.spanish).includes(q) || stripAccents(w.english).includes(q);
      }
      return true;
    });

    if (wb.sort === 'alpha') {
      list = list.slice().sort((a, b) => a.spanish.localeCompare(b.spanish, 'es'));
    } else if (wb.sort === 'wrong') {
      list = list.slice().sort((a, b) => (this.store.getCard(b.id)?.wrong || 0) - (this.store.getCard(a.id)?.wrong || 0));
    }

    const totalPages = Math.max(1, Math.ceil(list.length / wb.pageSize));
    if (wb.page > totalPages) wb.page = totalPages;
    const startIdx = (wb.page - 1) * wb.pageSize;
    const pageItems = list.slice(startIdx, startIdx + wb.pageSize);

    const statusBadge = (w) => {
      const st = this.store.getStatus(w.id, now);
      if (st === 'mastered') return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">암기완료</span>';
      if (st === 'due') return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800">복습대기</span>';
      if (st === 'learning') return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">학습중</span>';
      return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-500">미학습</span>';
    };

    this.root.innerHTML = `
      <section class="bg-white rounded-3xl border border-amber-200/90 p-4 sm:p-5 mb-5 shadow-2xs space-y-3">
        <div class="flex flex-col sm:flex-row gap-2.5">
          <div class="relative flex-1">
            <input id="wbSearch" type="search" value="${esc(wb.query)}" placeholder="스페인어 또는 영어 뜻 검색 (악센트 없이 검색 가능: e.g. arbol, water)..."
              class="w-full pl-9 pr-3.5 py-2.5 rounded-2xl bg-stone-50 border border-amber-200 text-sm text-stone-800 focus:outline-none focus:border-amber-400 focus:bg-white" />
            <svg class="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"/>
            </svg>
          </div>
          <button type="button" id="btnStudyFiltered" ${list.length ? '' : 'disabled'}
            class="study-btn shrink-0 px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-xs font-extrabold">
            🃏 이 ${list.length.toLocaleString()}단어로 플래시카드 시작
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <select id="wbDiff" class="text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2">
            <option value="all" ${f.difficulty === 'all' ? 'selected' : ''}>난이도 전체</option>
            <option value="beginner" ${f.difficulty === 'beginner' ? 'selected' : ''}>기초 (2,000)</option>
            <option value="intermediate" ${f.difficulty === 'intermediate' ? 'selected' : ''}>중급 (1,000)</option>
            <option value="advanced" ${f.difficulty === 'advanced' ? 'selected' : ''}>고급 (1,000)</option>
          </select>
          <select id="wbPos" class="text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2">
            <option value="all" ${f.pos === 'all' ? 'selected' : ''}>품사 전체</option>
            <option value="noun" ${f.pos === 'noun' ? 'selected' : ''}>명사 (noun)</option>
            <option value="verb" ${f.pos === 'verb' ? 'selected' : ''}>동사 (verb)</option>
            <option value="adjective" ${f.pos === 'adjective' ? 'selected' : ''}>형용사 (adj)</option>
            <option value="adverb" ${f.pos === 'adverb' ? 'selected' : ''}>부사 (adv)</option>
            <option value="other" ${f.pos === 'other' ? 'selected' : ''}>기타 품사</option>
          </select>
          <select id="wbGender" class="text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2">
            <option value="all" ${f.gender === 'all' ? 'selected' : ''}>명사 성별 전체</option>
            <option value="masculine" ${f.gender === 'masculine' ? 'selected' : ''}>♂ 남성 (el)</option>
            <option value="feminine" ${f.gender === 'feminine' ? 'selected' : ''}>♀ 여성 (la)</option>
            <option value="masculine/feminine" ${f.gender === 'masculine/feminine' ? 'selected' : ''}>⚥ 공통 (el/la)</option>
          </select>
          <select id="wbStatus" class="text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2">
            <option value="all" ${wb.status === 'all' ? 'selected' : ''}>암기상태 전체</option>
            <option value="new" ${wb.status === 'new' ? 'selected' : ''}>미학습</option>
            <option value="due" ${wb.status === 'due' ? 'selected' : ''}>복습대기</option>
            <option value="learning" ${wb.status === 'learning' ? 'selected' : ''}>학습중</option>
            <option value="mastered" ${wb.status === 'mastered' ? 'selected' : ''}>암기완료</option>
            <option value="difficult" ${wb.status === 'difficult' ? 'selected' : ''}>오답 노트</option>
            <option value="starred" ${wb.status === 'starred' ? 'selected' : ''}>★ 즐겨찾기</option>
          </select>
          <select id="wbSort" class="text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-2">
            <option value="id" ${wb.sort === 'id' ? 'selected' : ''}>기본 정렬</option>
            <option value="alpha" ${wb.sort === 'alpha' ? 'selected' : ''}>알파벳 A–Z</option>
            <option value="wrong" ${wb.sort === 'wrong' ? 'selected' : ''}>오답 많은 순</option>
          </select>
        </div>
      </section>

      <section class="bg-white rounded-3xl border border-amber-200/90 overflow-hidden shadow-2xs">
        <div class="px-4 py-3 bg-amber-50/60 border-b border-amber-200/70 flex items-center justify-between text-xs font-bold text-stone-600">
          <span>검색 결과 ${list.length.toLocaleString()}단어</span>
          <span>${wb.page} / ${totalPages} 페이지</span>
        </div>

        ${pageItems.length ? `
          <div class="divide-y divide-stone-100">
            ${pageItems.map((w) => {
              const star = this.store.isStarred(w.id);
              return `
                <div class="px-4 py-3 hover:bg-amber-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition">
                  <div class="flex items-center gap-3 min-w-0">
                    <button type="button" data-wb-speak="${w.id}" title="발음 듣기"
                      class="w-8 h-8 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-sm shrink-0 flex items-center justify-center">🔊</button>
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-es font-extrabold text-base text-stone-900">
                          ${w.pos === 'noun' && w.article ? `<span class="text-amber-700 font-semibold">${esc(w.article)}</span> ` : ''}${esc(w.spanish)}
                        </span>
                        <span class="font-es text-sm text-stone-600">— ${esc(w.english)}</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5 mt-1">
                        ${formatDiffBadge(w.difficulty)}
                        ${formatPosBadge(w.pos)}
                        ${formatGenderBadge(w)}
                      </div>
                    </div>
                  </div>
                  <div class="flex items-center gap-2 self-end sm:self-center shrink-0">
                    ${statusBadge(w)}
                    <button type="button" data-wb-star="${w.id}"
                      class="w-8 h-8 rounded-xl border text-sm transition ${star ? 'bg-amber-400 text-white border-amber-500' : 'bg-stone-50 text-stone-400 border-stone-200 hover:text-amber-500'}">★</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="p-10 text-center text-sm text-stone-500">조건에 맞는 단어가 없습니다. 필터를 조정해 보세요.</div>
        `}

        <!-- Pagination -->
        <div class="px-4 py-3 bg-stone-50 border-t border-stone-100 flex items-center justify-between">
          <button type="button" id="wbPrev" ${wb.page <= 1 ? 'disabled' : ''} class="px-3.5 py-1.5 rounded-xl bg-white border border-stone-200 text-xs font-bold disabled:opacity-40">← 이전</button>
          <span class="text-xs font-bold text-stone-600">${wb.page} / ${totalPages}</span>
          <button type="button" id="wbNext" ${wb.page >= totalPages ? 'disabled' : ''} class="px-3.5 py-1.5 rounded-xl bg-white border border-stone-200 text-xs font-bold disabled:opacity-40">다음 →</button>
        </div>
      </section>
    `;

    // Bind Wordbook events
    const searchEl = this.root.querySelector('#wbSearch');
    searchEl?.addEventListener('input', (e) => {
      this.wb.query = e.target.value;
      this.wb.page = 1;
      this.renderWordbookView();
      const again = document.getElementById('wbSearch');
      if (again) {
        again.focus();
        again.setSelectionRange(again.value.length, again.value.length);
      }
    });

    this.root.querySelector('#wbDiff')?.addEventListener('change', (e) => { this.filters.difficulty = e.target.value; this.wb.page = 1; this.render(); });
    this.root.querySelector('#wbPos')?.addEventListener('change', (e) => { this.filters.pos = e.target.value; this.wb.page = 1; this.render(); });
    this.root.querySelector('#wbGender')?.addEventListener('change', (e) => {
      this.filters.gender = e.target.value;
      if (e.target.value !== 'all') this.filters.pos = 'noun';
      this.wb.page = 1;
      this.render();
    });
    this.root.querySelector('#wbStatus')?.addEventListener('change', (e) => { this.wb.status = e.target.value; this.wb.page = 1; this.render(); });
    this.root.querySelector('#wbSort')?.addEventListener('change', (e) => { this.wb.sort = e.target.value; this.wb.page = 1; this.render(); });

    this.root.querySelector('#wbPrev')?.addEventListener('click', () => { this.wb.page = Math.max(1, this.wb.page - 1); this.render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    this.root.querySelector('#wbNext')?.addEventListener('click', () => { this.wb.page = Math.min(totalPages, this.wb.page + 1); this.render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });

    this.root.querySelector('#btnStudyFiltered')?.addEventListener('click', () => {
      const ids = list.slice(0, this.store.state.settings.sessionSize).map((w) => w.id);
      this.activeTab = 'flashcard';
      this.startFlashcards(ids);
      this.switchTab('flashcard');
    });

    const wordMap = new Map(pageItems.map((w) => [w.id, w]));
    this.root.querySelectorAll('[data-wb-speak]').forEach((b) => {
      b.addEventListener('click', () => {
        const w = wordMap.get(Number(b.getAttribute('data-wb-speak')));
        speakWord(w, this.store.state.settings);
      });
    });
    this.root.querySelectorAll('[data-wb-star]').forEach((b) => {
      b.addEventListener('click', () => {
        this.toggleCurrentStar(Number(b.getAttribute('data-wb-star')));
      });
    });
  }

  renderEmptyPool(mode) {
    return `
      <section class="bg-white rounded-3xl border border-amber-200 p-10 text-center max-w-md mx-auto">
        <p class="text-4xl mb-3">🍊</p>
        <h3 class="text-base font-extrabold text-stone-900 mb-1">현재 조건에 해당하는 단어가 없어요</h3>
        <p class="text-xs text-stone-500 mb-4">추출 방식을 <strong>스마트 SRS</strong> 또는 <strong>랜덤 셔플</strong>로 변경해 보세요.</p>
        <button type="button" onclick="window.__capyApp.resetScopeAndRestart('${mode}')"
          class="study-btn px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold">
          스마트 SRS로 전환하기
        </button>
      </section>
    `;
  }

  resetScopeAndRestart(mode) {
    this.filters.scope = 'smart';
    this.filters.gender = 'all';
    this.filters.trickyOnly = false;
    this.restartMode(mode);
  }
}

const app = new CapyEspanolApp();
window.__capyApp = app;
app.init();
