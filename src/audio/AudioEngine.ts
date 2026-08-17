export class AudioEngine {
  muted = false;
  private context?: AudioContext;
  private master?: GainNode;
  private engineGain?: GainNode;
  private engineOsc?: OscillatorNode;
  private engineHarmonic?: OscillatorNode;
  private tireGain?: GainNode;
  private windGain?: GainNode;

  async start(): Promise<void> {
    if (!this.context) this.createGraph();
    await this.context?.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.context?.currentTime ?? 0, 0.04);
    return this.muted;
  }

  update(speed: number, offroad: boolean): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const normalized = Math.min(1, Math.abs(speed) / 38);
    this.engineOsc?.frequency.setTargetAtTime(42 + normalized * 86, now, 0.08);
    this.engineHarmonic?.frequency.setTargetAtTime(84 + normalized * 172, now, 0.08);
    this.engineGain?.gain.setTargetAtTime(0.035 + normalized * 0.075, now, 0.1);
    this.tireGain?.gain.setTargetAtTime(normalized * (offroad ? 0.12 : 0.045), now, 0.12);
    this.windGain?.gain.setTargetAtTime(normalized * normalized * 0.055, now, 0.2);
  }

  private createGraph(): void {
    this.context = new AudioContext();
    this.master = this.context.createGain(); this.master.gain.value = 0.42; this.master.connect(this.context.destination);
    const engineFilter = this.context.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 520; engineFilter.Q.value = 1.2;
    this.engineGain = this.context.createGain(); this.engineGain.gain.value = 0.03; this.engineGain.connect(engineFilter); engineFilter.connect(this.master);
    this.engineOsc = this.context.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 42; this.engineOsc.connect(this.engineGain); this.engineOsc.start();
    this.engineHarmonic = this.context.createOscillator(); this.engineHarmonic.type = 'triangle'; this.engineHarmonic.frequency.value = 84;
    const harmonicGain = this.context.createGain(); harmonicGain.gain.value = 0.24; this.engineHarmonic.connect(harmonicGain); harmonicGain.connect(this.engineGain); this.engineHarmonic.start();
    this.tireGain = this.makeNoise('bandpass', 620); this.windGain = this.makeNoise('highpass', 900);
  }

  private makeNoise(type: BiquadFilterType, frequency: number): GainNode {
    const context = this.context as AudioContext;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
    const filter = context.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency; filter.Q.value = 0.6;
    const gain = context.createGain(); gain.gain.value = 0; source.connect(filter); filter.connect(gain); gain.connect(this.master as GainNode); source.start();
    return gain;
  }
}
