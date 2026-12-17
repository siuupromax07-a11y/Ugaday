class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.06, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playTurnStart() {
    this.tone(523.25, 0.14, 'triangle', 0.07, 0);
    this.tone(659.25, 0.18, 'triangle', 0.07, 0.09);
  }

  playTick() {
    this.tone(880, 0.06, 'sine', 0.035, 0);
  }

  playQuestion() {
    this.tone(440, 0.1, 'sine', 0.05, 0);
    this.tone(587.33, 0.12, 'sine', 0.05, 0.07);
  }

  playHint() {
    this.tone(659.25, 0.12, 'triangle', 0.05, 0);
    this.tone(783.99, 0.18, 'triangle', 0.05, 0.1);
  }

  playSuccess() {
    this.tone(523.25, 0.14, 'triangle', 0.08, 0);
    this.tone(659.25, 0.14, 'triangle', 0.08, 0.09);
    this.tone(783.99, 0.2, 'triangle', 0.08, 0.18);
    this.tone(1046.5, 0.35, 'triangle', 0.08, 0.28);
  }
}

export const soundFX = new SoundEngine();
