import { mpsToKmh } from '../config/speedUnits';

const ENGINE_SOUND_MUTED_KEY = 'quiet-mile-engine-sound-muted';

function loadMuted(): boolean {
  try { return localStorage.getItem(ENGINE_SOUND_MUTED_KEY) === 'true'; }
  catch { return false; }
}

export interface AudioMixLevels {
  engine: number;
  tires: number;
  wind: number;
}

export function getAudioMixLevels(speedKph: number, offroad: boolean): AudioMixLevels {
  const normalized = Math.min(1, Math.max(0, speedKph) / mpsToKmh(42));
  const airflow = Math.max(0, Math.min(1, (speedKph - 40) / 120));
  return {
    engine: 0.05 + normalized * 0.09,
    tires: normalized * (offroad ? 0.065 : 0.026),
    wind: airflow * airflow * 0.014
  };
}

export function runAudioMixProbe(): boolean {
  const levels = [0, 30, 60, 100, 150].map((speed) => getAudioMixLevels(speed, false));
  return levels[0].wind === 0 && levels[1].wind === 0 && levels[2].wind < 0.001 &&
    levels[3].wind < levels[3].tires && levels[4].wind < levels[4].engine * 0.12;
}

export class AudioEngine {
  muted = loadMuted();
  private context?: AudioContext;
  private masterGain?: GainNode;
  private engineBus?: GainNode;
  private tireBus?: GainNode;
  private windBus?: GainNode;
  private engineOsc?: OscillatorNode;
  private engineHarmonic?: OscillatorNode;
  private windOscillatorA?: OscillatorNode;
  private windOscillatorB?: OscillatorNode;

  async start(): Promise<void> {
    if (!this.context) this.createGraph();
    await this.context?.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.masterGain?.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.context?.currentTime ?? 0, 0.04);
    try { localStorage.setItem(ENGINE_SOUND_MUTED_KEY, String(this.muted)); } catch { /* Storage can be unavailable. */ }
    return this.muted;
  }

  update(speed: number, offroad: boolean, rpm = 900): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const speedKph = mpsToKmh(Math.abs(speed));
    const mix = getAudioMixLevels(speedKph, offroad);
    const normalizedRpm = Math.max(0, Math.min(1, (rpm - 900) / 5600));
    this.engineOsc?.frequency.setTargetAtTime(42 + normalizedRpm * 112, now, 0.055);
    this.engineHarmonic?.frequency.setTargetAtTime(84 + normalizedRpm * 224, now, 0.055);
    this.engineBus?.gain.setTargetAtTime(mix.engine, now, 0.1);
    this.tireBus?.gain.setTargetAtTime(mix.tires, now, 0.14);
    const airflow = Math.max(0, Math.min(1, (speedKph - 40) / 120));
    this.windBus?.gain.setTargetAtTime(mix.wind, now, 0.28);
    this.windOscillatorA?.frequency.setTargetAtTime(18 + airflow * 24, now, 0.3);
    this.windOscillatorB?.frequency.setTargetAtTime(27 + airflow * 33, now, 0.3);
  }

  triggerBackfire(intensity: number): void {
    if (!this.context || !this.masterGain) return;
    const context = this.context;
    const now = context.currentTime;
    const strength = Math.max(0.35, Math.min(1, intensity));
    const duration = 0.16;

    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const envelope = 1 - i / data.length;
      data[i] = (Math.random() * 2 - 1) * envelope * envelope;
    }
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 180;
    filter.Q.value = 0.7;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22 * strength, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    noise.connect(filter); filter.connect(gain); gain.connect(this.masterGain);
    noise.start(now); noise.stop(now + duration);

    const thump = context.createOscillator();
    const thumpGain = context.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(92, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    thumpGain.gain.setValueAtTime(0.12 * strength, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    thump.connect(thumpGain); thumpGain.connect(this.masterGain);
    thump.start(now); thump.stop(now + 0.14);
  }

  private createGraph(): void {
    this.context = new AudioContext();
    this.masterGain = this.context.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.42;
    this.masterGain.connect(this.context.destination);

    const engineFilter = this.context.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 520; engineFilter.Q.value = 1.2;
    this.engineBus = this.context.createGain(); this.engineBus.gain.value = 0.03; this.engineBus.connect(engineFilter); engineFilter.connect(this.masterGain);
    this.engineOsc = this.context.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 42; this.engineOsc.connect(this.engineBus); this.engineOsc.start();
    this.engineHarmonic = this.context.createOscillator(); this.engineHarmonic.type = 'triangle'; this.engineHarmonic.frequency.value = 84;
    const harmonicGain = this.context.createGain(); harmonicGain.gain.value = 0.24; this.engineHarmonic.connect(harmonicGain); harmonicGain.connect(this.engineBus); this.engineHarmonic.start();

    this.tireBus = this.createRoadRumble();
    this.windBus = this.context.createGain();
    this.windBus.gain.value = 0;
    const airflowFilter = this.context.createBiquadFilter();
    airflowFilter.type = 'lowpass';
    airflowFilter.frequency.value = 150;
    airflowFilter.Q.value = 0.45;
    this.windBus.connect(airflowFilter); airflowFilter.connect(this.masterGain);
    this.windOscillatorA = this.context.createOscillator();
    this.windOscillatorA.type = 'sine';
    this.windOscillatorA.frequency.value = 18;
    this.windOscillatorB = this.context.createOscillator();
    this.windOscillatorB.type = 'triangle';
    this.windOscillatorB.frequency.value = 27;
    const windBLevel = this.context.createGain(); windBLevel.gain.value = 0.22;
    this.windOscillatorA.connect(this.windBus);
    this.windOscillatorB.connect(windBLevel); windBLevel.connect(this.windBus);
    this.windOscillatorA.start(); this.windOscillatorB.start();
  }

  private createRoadRumble(): GainNode {
    const context = this.context as AudioContext;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
    const band = context.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 230; band.Q.value = 0.85;
    const low = context.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 620; low.Q.value = 0.5;
    const gain = context.createGain(); gain.gain.value = 0;
    source.connect(band); band.connect(low); low.connect(gain); gain.connect(this.masterGain as GainNode); source.start();
    return gain;
  }
}
