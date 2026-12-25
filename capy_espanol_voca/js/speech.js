/**
 * Spanish Web Speech API Pronouncer
 * Picks the best available Spanish voice (es-ES or es-MX / es-US fallback)
 */

class SpanishSpeaker {
  constructor() {
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.voices = [];
    if (this.supported) {
      this.refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => this.refreshVoices();
    }
  }

  refreshVoices() {
    if (!this.supported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
  }

  pickVoice(preferredLang = 'es-ES') {
    if (!this.voices.length) this.refreshVoices();
    const pref = preferredLang.toLowerCase();
    // Exact match first (prefer Google/Microsoft natural voices if present)
    const exact = this.voices.filter((v) => v.lang.toLowerCase() === pref);
    if (exact.length) {
      return exact.find((v) => /google|microsoft|natural|online/i.test(v.name)) || exact[0];
    }
    // Prefix match (e.g. es-419, es-US, es-MX, es-ES)
    const anyEs = this.voices.filter((v) => v.lang.toLowerCase().startsWith('es'));
    if (anyEs.length) {
      return anyEs.find((v) => /google|microsoft|natural/i.test(v.name)) || anyEs[0];
    }
    return null;
  }

  speak(text, { lang = 'es-ES', rate = 0.95 } = {}) {
    if (!this.supported || !text) return false;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.rate = rate;
      const voice = this.pickVoice(lang);
      if (voice) utter.voice = voice;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    if (this.supported) {
      window.speechSynthesis.cancel();
    }
  }
}

export const speaker = new SpanishSpeaker();
