import { mpsToKmh } from '../config/speedUnits';
import type { BackfireEvent, VehicleAudioState, VehicleSurfaceAudio } from './VehicleAudioState';

const MUTED_KEY = 'quiet-mile-game-sound-muted';
const LEGACY_MUTED_KEY = 'quiet-mile-engine-sound-muted';
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
function loadMuted(): boolean { try { const value=localStorage.getItem(MUTED_KEY);return value!==null?value==='true':localStorage.getItem(LEGACY_MUTED_KEY)==='true'; } catch { return false; } }

export interface AudioMixLevels { engine: number; tires: number; wind: number }
export function getAudioMixLevels(kph: number, offroad: boolean): AudioMixLevels {
  const road = clamp01((kph - 32) / 210), air = clamp01((kph - 95) / 280);
  return { engine: .12, tires: road * (offroad ? .14 : .075), wind: air * air * .055 };
}
export function runAudioMixProbe(): boolean {
  const a = [0,30,60,100,150,375].map((v) => getAudioMixLevels(v,false));
  return a[0].wind === 0 && a[2].wind === 0 && a[3].wind < .001 && a[5].wind < a[5].engine;
}

export interface VehicleAudioDebugState {
  rpm:number; gear:number; throttle:number; engineLoad:number; exhaustGain:number; intakeGain:number;
  mechanicalGain:number; surface:VehicleSurfaceAudio; roadGain:number; brake:number; brakeGain:number;
  longitudinalSlip:number; lateralSlip:number; scrubGain:number; squealGain:number; airflowGain:number;
  suspensionEvent:boolean; vehicleMaster:number; backfireEvent:boolean; backfireIntensity:number;
  backfireType:'NONE'|'SOFT'|'MEDIUM'|'HARD'; backfireCooldown:number; backfireGain:number;
}
interface NoiseLayer { source:AudioBufferSourceNode; gain:GainNode; filter:BiquadFilterNode }

export class AudioEngine {
  muted = loadMuted();
  readonly debug: VehicleAudioDebugState = { rpm:900,gear:1,throttle:0,engineLoad:0,exhaustGain:0,intakeGain:0,
    mechanicalGain:0,surface:'asphalt',roadGain:0,brake:0,brakeGain:0,longitudinalSlip:0,lateralSlip:0,
    scrubGain:0,squealGain:0,airflowGain:0,suspensionEvent:false,vehicleMaster:.72,backfireEvent:false,
    backfireIntensity:0,backfireType:'NONE',backfireCooldown:0,backfireGain:0 };
  private context?:AudioContext; private vehicleMaster?:GainNode; private engineToggle?:GainNode;
  private roadBus!:GainNode; private brakesBus!:GainNode; private bodyBus!:GainNode; private airBus!:GainNode;
  private sharedNoise?:AudioBuffer;
  private exhaustPanner?:StereoPannerNode; private backfirePanner?:StereoPannerNode;
  private exhaustOsc?:OscillatorNode; private exhaustHarmonic?:OscillatorNode; private exhaustGain?:GainNode;
  private combustionOsc?:OscillatorNode; private combustionGain?:GainNode; private mechanicalOsc?:OscillatorNode;
  private mechanicalGain?:GainNode; private drivetrainOsc?:OscillatorNode; private drivetrainGain?:GainNode;
  private intake?:NoiseLayer; private asphalt?:NoiseLayer; private grass?:NoiseLayer; private brakeFriction?:NoiseLayer;
  private tireScrub?:NoiseLayer; private tireSquealOsc?:OscillatorNode; private tireSquealGain?:GainNode;
  private bodyRattle?:NoiseLayer; private airflow?:NoiseLayer; private shiftOsc?:OscillatorNode; private shiftGain?:GainNode;
  private suspensionOsc?:OscillatorNode; private suspensionGain?:GainNode; private backfireOsc?:OscillatorNode;
  private backfireTailOsc?:OscillatorNode; private backfireGain?:GainNode; private backfireTailGain?:GainNode;
  private backfireCrack?:NoiseLayer; private previousGear=1; private previousBrake=0; private previousAcceleration=0;
  private suspensionCooldown=0; private backfireReadyAt=0; private backfireDebugUntil=0; private paused=false;

  async start():Promise<void>{ if(!this.context)this.createGraph(); await this.context?.resume(); }
  toggleMute():boolean { this.muted=!this.muted; const now=this.context?.currentTime??0;
    this.vehicleMaster?.gain.setTargetAtTime(this.muted||this.paused?0:.72,now,.035);
    try{localStorage.setItem(MUTED_KEY,String(this.muted));}catch{/* unavailable */} return this.muted; }
  setPaused(paused:boolean):void { if(this.paused===paused)return;this.paused=paused;const now=this.context?.currentTime??0;
    this.vehicleMaster?.gain.setTargetAtTime(paused||this.muted?0:.72,now,.045); }

  update(s:VehicleAudioState,dt:number):void {
    if(!this.context)return; const now=this.context.currentTime,kph=mpsToKmh(Math.abs(s.speedMps));
    const rn=clamp01((s.rpm-900)/5600), load=clamp01(s.throttle*(.58+rn*.32)+clamp01(s.longitudinalAcceleration/5.5)*.2);
    const firing=Math.max(52,s.rpm/60*4), coast=s.throttle<.035&&s.rpm>1900&&kph>20;
    const exhaust=.055+rn*.055+load*.105+(coast?.012:0), combustion=.018+rn*.032+load*.047;
    const intake=s.throttle*s.throttle*(.012+rn*.075), mechanical=.006+rn*.014+(1-load)*rn*.005;
    this.p(this.exhaustOsc?.frequency,firing*.48,now,.045); this.p(this.exhaustHarmonic?.frequency,firing*.96,now,.05);
    this.p(this.exhaustGain?.gain,exhaust,now,.07); this.p(this.combustionOsc?.frequency,firing,now,.04);
    this.p(this.combustionGain?.gain,combustion,now,.065); this.p(this.intake?.gain.gain,intake,now,.08);
    this.p(this.intake?.filter.frequency,145+rn*610+load*160,now,.09); this.p(this.mechanicalOsc?.frequency,Math.min(720,firing*1.55),now,.055);
    this.p(this.mechanicalGain?.gain,mechanical,now,.1);
    this.p(this.exhaustPanner?.pan,clamp01((s.listenerSide+1)/2)*.18-.09,now,.12);
    this.p(this.backfirePanner?.pan,clamp01((s.listenerSide+1)/2)*.28-.14,now,.12);
    const drive=clamp01((kph-12)/300)*(.007+s.gear*.0012); this.p(this.drivetrainOsc?.frequency,38+kph*.58,now,.08); this.p(this.drivetrainGain?.gain,drive,now,.12);
    if(s.gear!==this.previousGear)this.triggerShift(s.gear>this.previousGear?1:-1,now); this.previousGear=s.gear;
    const rolling=clamp01((kph-32)/210), asphalt=s.surface==='asphalt'?rolling*(.018+rolling*.055):0;
    const grass=s.surface==='grass'?clamp01(kph/120)*.13:0; this.p(this.asphalt?.gain.gain,asphalt,now,.16);
    this.p(this.asphalt?.filter.frequency,170+rolling*330,now,.2); this.p(this.grass?.gain.gain,grass,now,.11);
    this.p(this.grass?.filter.frequency,115+clamp01(kph/160)*260,now,.15);
    const slip=Math.max(s.longitudinalSlip,s.lateralSlip), scrub=clamp01((slip-.12)/.43)*clamp01(kph/85);
    const squeal=clamp01((slip-.52)/.42)*clamp01((kph-15)/110); this.p(this.tireScrub?.gain.gain,scrub*.075,now,.065);
    this.p(this.tireScrub?.filter.frequency,410+scrub*620,now,.08); this.p(this.tireSquealOsc?.frequency,610+squeal*185+Math.abs(s.steering)*45,now,.055);
    this.p(this.tireSquealGain?.gain,squeal*.045,now,.055);
    const braking=s.brake*clamp01(kph/150)*clamp01((-s.longitudinalAcceleration+.8)/7);
    this.p(this.brakeFriction?.gain.gain,braking*.065,now,.075); this.p(this.brakeFriction?.filter.frequency,520+braking*520,now,.09);
    const air=clamp01((kph-95)/280),airGain=air*air*.055; this.p(this.airflow?.gain.gain,airGain,now,.28); this.p(this.airflow?.filter.frequency,145+air*390,now,.3);
    const rough=s.surface==='asphalt'?0:clamp01(kph/115); this.p(this.bodyRattle?.gain.gain,rough*.018,now,.16); this.p(this.bodyRattle?.filter.frequency,95+rough*125,now,.18);
    this.suspensionCooldown=Math.max(0,this.suspensionCooldown-dt); const brakeOnset=s.brake-this.previousBrake;
    const event=this.suspensionCooldown===0&&((brakeOnset>.28&&this.previousAcceleration-s.longitudinalAcceleration>1.4&&kph>35)||Math.abs(s.suspensionTravel)>.13);
    if(event){this.triggerSuspension(clamp01(Math.max(brakeOnset,Math.abs(s.suspensionTravel)*3)),now);this.suspensionCooldown=.32;}
    this.previousBrake=s.brake;this.previousAcceleration=s.longitudinalAcceleration;
    Object.assign(this.debug,{rpm:s.rpm,gear:s.gear,throttle:s.throttle,engineLoad:load,exhaustGain:exhaust,intakeGain:intake,
      mechanicalGain:mechanical,surface:s.surface,roadGain:asphalt+grass,brake:s.brake,brakeGain:braking*.065,
      longitudinalSlip:s.longitudinalSlip,lateralSlip:s.lateralSlip,scrubGain:scrub*.075,squealGain:squeal*.045,
      airflowGain:airGain,suspensionEvent:event,backfireEvent:now<this.backfireDebugUntil,
      backfireGain:now<this.backfireDebugUntil?this.debug.backfireGain:0,backfireCooldown:Math.max(0,this.backfireReadyAt-now)});
  }

  triggerBackfire(e:BackfireEvent):void { if(!this.context||this.muted)return; const now=this.context.currentTime;if(now<this.backfireReadyAt)return;
    const strength=Math.max(.25,Math.min(1,e.intensity)),hard=strength>.84,medium=strength>.55,duration=hard?.19:medium?.145:.1,gain=.08+strength*.16;
    this.backfireReadyAt=now+(hard?.16:.11);this.p(this.backfireOsc?.frequency,74+strength*48+e.gear*2,now,.01);this.p(this.backfireTailOsc?.frequency,42+strength*24,now,.01);
    this.backfireDebugUntil=now+.24;
    this.env(this.backfireGain?.gain,gain,duration,now,.006);this.env(this.backfireTailGain?.gain,gain*.42,duration*1.45,now,.012);
    this.env(this.backfireCrack?.gain.gain,gain*.34,duration*.58,now,.003);this.p(this.backfireCrack?.filter.frequency,520+strength*430,now,.008);
    Object.assign(this.debug,{backfireEvent:true,backfireIntensity:strength,backfireType:hard?'HARD':medium?'MEDIUM':'SOFT',backfireCooldown:this.backfireReadyAt-now,backfireGain:gain});
  }

  private createGraph():void { const c=this.context=new AudioContext(),comp=c.createDynamicsCompressor();comp.threshold.value=-8;comp.knee.value=9;comp.ratio.value=3;comp.attack.value=.008;comp.release.value=.16;
    this.sharedNoise=this.noiseBuffer();
    this.vehicleMaster=c.createGain();this.vehicleMaster.gain.value=this.muted?0:.72;this.vehicleMaster.connect(comp);comp.connect(c.destination);
    this.engineToggle=c.createGain();this.engineToggle.gain.value=1;this.engineToggle.connect(this.vehicleMaster);
    this.roadBus=c.createGain();this.roadBus.gain.value=1;this.roadBus.connect(this.vehicleMaster);
    this.brakesBus=c.createGain();this.brakesBus.gain.value=1;this.brakesBus.connect(this.vehicleMaster);
    this.bodyBus=c.createGain();this.bodyBus.gain.value=1;this.bodyBus.connect(this.vehicleMaster);
    this.airBus=c.createGain();this.airBus.gain.value=1;this.airBus.connect(this.vehicleMaster);
    const filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=280;const sat=c.createWaveShaper();sat.curve=this.curve(1.55);sat.oversample='2x';
    this.exhaustPanner=c.createStereoPanner();this.exhaustGain=c.createGain();this.exhaustGain.gain.value=0;this.exhaustGain.connect(sat);sat.connect(filter);filter.connect(this.exhaustPanner);this.exhaustPanner.connect(this.engineToggle);
    this.exhaustOsc=this.osc('triangle',30,this.exhaustGain);this.exhaustHarmonic=this.osc('sawtooth',60,this.exhaustGain,.18);
    const comb=c.createBiquadFilter();comb.type='bandpass';comb.frequency.value=360;comb.Q.value=.72;this.combustionGain=c.createGain();this.combustionGain.gain.value=0;this.combustionGain.connect(comb);comb.connect(this.engineToggle);this.combustionOsc=this.osc('square',60,this.combustionGain);
    this.intake=this.noise(this.engineToggle,'lowpass',220);this.mechanicalGain=c.createGain();this.mechanicalGain.gain.value=0;this.mechanicalGain.connect(this.engineToggle);this.mechanicalOsc=this.osc('triangle',120,this.mechanicalGain);
    this.drivetrainGain=c.createGain();this.drivetrainGain.gain.value=0;this.drivetrainGain.connect(this.engineToggle);this.drivetrainOsc=this.osc('sine',40,this.drivetrainGain);this.shiftGain=c.createGain();this.shiftGain.gain.value=0;this.shiftGain.connect(this.engineToggle);this.shiftOsc=this.osc('triangle',70,this.shiftGain);
    this.asphalt=this.noise(this.roadBus,'bandpass',250,.7);this.grass=this.noise(this.roadBus,'lowpass',260,.55);this.brakeFriction=this.noise(this.brakesBus,'bandpass',620,1.15);this.tireScrub=this.noise(this.roadBus,'bandpass',520,.8);
    this.tireSquealGain=c.createGain();this.tireSquealGain.gain.value=0;this.tireSquealGain.connect(this.roadBus);this.tireSquealOsc=this.osc('triangle',680,this.tireSquealGain);this.bodyRattle=this.noise(this.bodyBus,'bandpass',130,1.3);this.airflow=this.noise(this.airBus,'lowpass',180,.42);
    this.suspensionGain=c.createGain();this.suspensionGain.gain.value=0;this.suspensionGain.connect(this.bodyBus);this.suspensionOsc=this.osc('triangle',55,this.suspensionGain);
    this.backfirePanner=c.createStereoPanner();this.backfirePanner.connect(this.engineToggle);this.backfireGain=c.createGain();this.backfireGain.gain.value=0;this.backfireGain.connect(this.backfirePanner);this.backfireOsc=this.osc('triangle',90,this.backfireGain);this.backfireTailGain=c.createGain();this.backfireTailGain.gain.value=0;this.backfireTailGain.connect(this.backfirePanner);this.backfireTailOsc=this.osc('sine',52,this.backfireTailGain);this.backfireCrack=this.noise(this.backfirePanner,'bandpass',700,.8);
  }
  private osc(type:OscillatorType,f:number,d:AudioNode,level=1):OscillatorNode{const c=this.context as AudioContext,o=c.createOscillator();o.type=type;o.frequency.value=f;if(level===1)o.connect(d);else{const g=c.createGain();g.gain.value=level;o.connect(g);g.connect(d);}o.start();return o;}
  private noise(d:AudioNode,type:BiquadFilterType,f:number,q=.6):NoiseLayer{const c=this.context as AudioContext,s=c.createBufferSource();s.buffer=this.sharedNoise as AudioBuffer;s.loop=true;const filter=c.createBiquadFilter();filter.type=type;filter.frequency.value=f;filter.Q.value=q;const gain=c.createGain();gain.gain.value=0;s.connect(filter);filter.connect(gain);gain.connect(d);s.start();return{source:s,gain,filter};}
  private noiseBuffer():AudioBuffer{const c=this.context as AudioContext,b=c.createBuffer(1,c.sampleRate*2,c.sampleRate),data=b.getChannelData(0);let seed=0x7412ac9d;for(let i=0;i<data.length;i++){seed=Math.imul(seed^seed>>>15,2246822519);data[i]=((seed>>>0)/2147483648-1)*.72;}return b;}
  private curve(a:number):Float32Array<ArrayBuffer>{const x=new Float32Array(256);for(let i=0;i<x.length;i++){const v=i/127.5-1;x[i]=Math.tanh(v*a)/Math.tanh(a);}return x;}
  private triggerShift(direction:1|-1,now:number):void{this.p(this.shiftOsc?.frequency,direction>0?62:86,now,.005);this.env(this.shiftGain?.gain,direction>0?.055:.04,.105,now,.008);}
  private triggerSuspension(strength:number,now:number):void{this.p(this.suspensionOsc?.frequency,46+strength*24,now,.005);this.env(this.suspensionGain?.gain,.035+strength*.075,.13,now,.008);}
  private env(p:AudioParam|undefined,peak:number,duration:number,now:number,attack:number):void{if(!p)return;p.cancelScheduledValues(now);p.setValueAtTime(.0001,now);p.exponentialRampToValueAtTime(Math.max(.0001,peak),now+attack);p.exponentialRampToValueAtTime(.0001,now+duration);}
  private p(p:AudioParam|undefined,v:number,now:number,t:number):void{p?.setTargetAtTime(v,now,t);}
}
