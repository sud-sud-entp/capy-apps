/**
 * SM-2 Spaced Repetition System & LocalStorage Progress Store
 * Namespace: capy_espanol_voca_v1
 */

export const STORAGE_KEY = 'capy_espanol_voca_v1';

const DAY_MS = 24 * 60 * 60 * 1000;

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultState() {
  return {
    version: 1,
    cards: {}, // { [wordId]: { reps, interval, ease, due, lapses, lastReviewed, correct, wrong } }
    starred: {}, // { [wordId]: true }
    settings: {
      dailyGoal: 20,
      sessionSize: 20,
      direction: 'es-en', // 'es-en' | 'en-es'
      hideArticleOnFront: true,
      autoSpeak: true,
      speechLang: 'es-ES',
      speechRate: 0.95,
    },
    stats: {
      streak: 0,
      lastStudyDate: null,
      dailyLog: {}, // { 'YYYY-MM-DD': count }
      totalReviews: 0,
    },
  };
}

export class SRSStore {
  constructor() {
    this.state = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        settings: { ...base.settings, ...(parsed.settings || {}) },
        stats: {
          ...base.stats,
          ...(parsed.stats || {}),
          dailyLog: { ...(parsed.stats?.dailyLog || {}) },
        },
        cards: parsed.cards || {},
        starred: parsed.starred || {},
      };
    } catch {
      return defaultState();
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (err) {
      console.warn('Failed to save progress:', err);
    }
  }

  getCard(id) {
    return this.state.cards[id] || null;
  }

  isStarred(id) {
    return Boolean(this.state.starred[id]);
  }

  toggleStar(id) {
    if (this.state.starred[id]) {
      delete this.state.starred[id];
    } else {
      this.state.starred[id] = true;
    }
    this.save();
    return Boolean(this.state.starred[id]);
  }

  updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...patch };
    this.save();
  }

  /**
   * Compute next SM-2 state for a rating:
   * rating: 1 (Again), 2 (Hard), 3 (Good), 4 (Easy)
   */
  previewInterval(id, rating) {
    const cur = this.getCard(id) || { reps: 0, interval: 0, ease: 2.5, lapses: 0 };
    const next = this._computeNext(cur, rating, Date.now());
    if (rating === 1) return '오늘 다시';
    if (next.interval < 1) return '오늘';
    if (next.interval === 1) return '1일 후';
    if (next.interval < 30) return `${next.interval}일 후`;
    const months = Math.round((next.interval / 30) * 10) / 10;
    return `${months}개월 후`;
  }

  _computeNext(cur, rating, now) {
    let reps = cur.reps || 0;
    let interval = cur.interval || 0;
    let ease = cur.ease || 2.5;
    let lapses = cur.lapses || 0;

    if (rating === 1) {
      // Again
      reps = 0;
      interval = 0;
      lapses += 1;
      ease = Math.max(1.3, ease - 0.2);
      return { reps, interval, ease, lapses, due: now + 10 * 60 * 1000 };
    }

    if (rating === 2) {
      // Hard
      if (reps === 0) {
        reps = 1;
        interval = 1;
      } else {
        reps += 1;
        interval = Math.max(1, Math.round(interval * 1.2));
      }
      ease = Math.max(1.3, ease - 0.15);
    } else if (rating === 3) {
      // Good
      if (reps === 0) {
        interval = 1;
      } else if (reps === 1) {
        interval = 6;
      } else {
        interval = Math.round(interval * ease);
      }
      reps += 1;
    } else if (rating === 4) {
      // Easy
      if (reps === 0) {
        interval = 4;
      } else if (reps === 1) {
        interval = 10;
      } else {
        interval = Math.round(interval * ease * 1.3);
      }
      reps += 1;
      ease = Math.min(3.2, ease + 0.15);
    }

    return {
      reps,
      interval,
      ease: Math.round(ease * 100) / 100,
      lapses,
      due: now + interval * DAY_MS,
    };
  }

  review(id, rating) {
    const now = Date.now();
    const prev = this.getCard(id) || {
      reps: 0,
      interval: 0,
      ease: 2.5,
      lapses: 0,
      correct: 0,
      wrong: 0,
    };
    const next = this._computeNext(prev, rating, now);
    this.state.cards[id] = {
      ...prev,
      ...next,
      lastReviewed: now,
      correct: (prev.correct || 0) + (rating >= 2 ? 1 : 0),
      wrong: (prev.wrong || 0) + (rating === 1 ? 1 : 0),
    };

    // Update daily stats & streak
    const today = todayKey();
    const yesterday = todayKey(new Date(now - DAY_MS));
    if (this.state.stats.lastStudyDate !== today) {
      if (this.state.stats.lastStudyDate === yesterday) {
        this.state.stats.streak = (this.state.stats.streak || 0) + 1;
      } else {
        this.state.stats.streak = 1;
      }
      this.state.stats.lastStudyDate = today;
    }
    this.state.stats.dailyLog[today] = (this.state.stats.dailyLog[today] || 0) + 1;
    this.state.stats.totalReviews = (this.state.stats.totalReviews || 0) + 1;

    this.save();
    return this.state.cards[id];
  }

  /**
   * Card status: 'new' | 'due' | 'learning' | 'mastered'
   */
  getStatus(id, now = Date.now()) {
    const c = this.state.cards[id];
    if (!c) return 'new';
    if (c.due <= now) return 'due';
    if (c.interval >= 14 && c.reps >= 3) return 'mastered';
    return 'learning';
  }

  getTodayCount() {
    return this.state.stats.dailyLog[todayKey()] || 0;
  }

  getStreak() {
    const today = todayKey();
    const yesterday = todayKey(new Date(Date.now() - DAY_MS));
    if (this.state.stats.lastStudyDate === today || this.state.stats.lastStudyDate === yesterday) {
      return this.state.stats.streak || 0;
    }
    return 0;
  }

  getSummary(words) {
    const now = Date.now();
    const summary = {
      total: words.length,
      newCount: 0,
      dueCount: 0,
      learningCount: 0,
      masteredCount: 0,
      starredCount: 0,
      difficultCount: 0,
      byLevel: {
        beginner: { total: 0, studied: 0, mastered: 0, due: 0 },
        intermediate: { total: 0, studied: 0, mastered: 0, due: 0 },
        advanced: { total: 0, studied: 0, mastered: 0, due: 0 },
      },
    };

    for (const w of words) {
      const st = this.getStatus(w.id, now);
      const c = this.state.cards[w.id];
      const lvl = summary.byLevel[w.difficulty];
      if (lvl) lvl.total += 1;

      if (st === 'new') summary.newCount += 1;
      else {
        if (lvl) lvl.studied += 1;
        if (st === 'due') {
          summary.dueCount += 1;
          if (lvl) lvl.due += 1;
        } else if (st === 'mastered') {
          summary.masteredCount += 1;
          if (lvl) lvl.mastered += 1;
        } else {
          summary.learningCount += 1;
        }
      }

      if (this.state.starred[w.id]) summary.starredCount += 1;
      if (c && (c.wrong >= 1 || c.lapses >= 1)) summary.difficultCount += 1;
    }
    return summary;
  }

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !parsed.cards) {
      throw new Error('올바른 Capy Español Voca 백업 파일이 아닙니다.');
    }
    const base = defaultState();
    this.state = {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings || {}) },
      stats: { ...base.stats, ...(parsed.stats || {}) },
    };
    this.save();
  }

  resetAll() {
    this.state = defaultState();
    this.save();
  }
}
