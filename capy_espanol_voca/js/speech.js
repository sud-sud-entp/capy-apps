/**
 * Native Spanish Audio Pronouncer
 *
 * Strategy:
 * 1. Native Spanish MP3 audio via Google TTS endpoints (requires page-level
 *    <meta name="referrer" content="no-referrer"> so no Referer header is sent).
 *    Works consistently on Korean/English Windows, macOS, iOS, and Android even
 *    when no local Spanish OS voice pack is installed.
 * 2. Verified Spanish Web Speech API voice ONLY when an actual es-* / es_*
 *    voice exists (never falls back to Korean/English system voices).
 */

class SpanishSpeaker {
  constructor() {
    this.speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.voices = [];
    this.currentAudio = null;
    this.audioCache = new Map(); // key: `${lang}|${text}` -> HTMLAudioElement
    this.playToken = 0;

    if (this.speechSupported) {
      this.refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => this.refreshVoices();
    }
  }

  refreshVoices() {
    if (!this.speechSupported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
  }

  /**
   * Returns a REAL Spanish voice or null (never a Korean/English fallback).
   */
  pickSpanishWebVoice(preferredLang = 'es-ES') {
    if (!this.speechSupported) return null;
    if (!this.voices.length) this.refreshVoices();

    const norm = (l) => String(l || '').replace('_', '-').toLowerCase();
    const pref = norm(preferredLang);
    const spanishVoices = this.voices.filter((v) => /^es(-|$)/.test(norm(v.lang)));
    if (!spanishVoices.length) return null;

    const exact = spanishVoices.filter((v) => norm(v.lang) === pref);
    const pool = exact.length ? exact : spanishVoices;
    return (
      pool.find((v) => /natural|online|google|neural|paulina|mónica|monica|jorge|elena|alvaro|elvira|dalia/i.test(v.name)) ||
      pool[0]
    );
  }

  _buildUrls(text, lang) {
    const q = encodeURIComponent(text);
    const tl = encodeURIComponent(lang || 'es-ES');
    return [
      `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=${tl}&q=${q}`,
      `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${q}`,
    ];
  }

  _playAudioUrl(url, rate, token) {
    return new Promise((resolve, reject) => {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.playbackRate = rate;
      if ('preservesPitch' in audio) audio.preservesPitch = true;

      const cleanup = () => {
        audio.oncanplaythrough = null;
        audio.onerror = null;
      };

      audio.onerror = () => {
        cleanup();
        reject(new Error('audio_load_error'));
      };

      audio.src = url;
      this.currentAudio = audio;

      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (token !== this.playToken) {
            audio.pause();
            return resolve(audio);
          }
          audio.playbackRate = rate;
          resolve(audio);
        }).catch((err) => {
          cleanup();
          reject(err);
        });
      } else {
        resolve(audio);
      }
    });
  }

  _speakWebSpanish(text, lang, rate) {
    const voice = this.pickSpanishWebVoice(lang);
    if (!voice) return false;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.voice = voice;
      utter.lang = voice.lang;
      utter.rate = rate;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  async speak(text, { lang = 'es-ES', rate = 0.95 } = {}) {
    if (!text) return false;
    this.stop();
    const token = ++this.playToken;
    const cacheKey = `${lang}|${text}`;

    // 1. Replay instantly from in-memory cache if available
    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      try {
        cached.currentTime = 0;
        cached.playbackRate = rate;
        if ('preservesPitch' in cached) cached.preservesPitch = true;
        this.currentAudio = cached;
        await cached.play();
        return true;
      } catch (err) {
        if (err && err.name === 'NotAllowedError') return false;
        this.audioCache.delete(cacheKey);
      }
    }

    // 2. Native Spanish MP3 audio (es-ES / es-MX)
    const urls = this._buildUrls(text, lang);
    for (const url of urls) {
      if (token !== this.playToken) return false;
      try {
        const audio = await this._playAudioUrl(url, rate, token);
        if (this.audioCache.size > 120) {
          const oldest = this.audioCache.keys().next().value;
          this.audioCache.delete(oldest);
        }
        this.audioCache.set(cacheKey, audio);
        return true;
      } catch (err) {
        // Browser blocked unprompted autoplay before first user click — don't spam fallback
        if (err && err.name === 'NotAllowedError') return false;
      }
    }

    // 3. Fallback ONLY to a verified native Spanish OS/browser voice (never Korean/English)
    if (token !== this.playToken) return false;
    return this._speakWebSpanish(text, lang, rate);
  }

  stop() {
    this.playToken += 1;
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
    if (this.speechSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }
}

export const speaker = new SpanishSpeaker();
