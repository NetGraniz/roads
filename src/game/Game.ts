import {
  ACESFilmicToneMapping, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { AudioEngine, runAudioMixProbe } from '../audio/AudioEngine';
import type { BackfireEvent, VehicleAudioState } from '../audio/VehicleAudioState';
import { MusicPlayer, type BassAnalysis } from '../audio/MusicPlayer';
import { CONFIG, GRAPHICS_PROFILES } from '../config/gameConfig';
import { loadGraphicsSettings, type GraphicsSettings } from '../config/GraphicsSettings';
import { mpsToKmh } from '../config/speedUnits';
import { InputManager, runGamepadInputProbe, type GameAction } from '../input/InputManager';
import { UI } from '../ui/UI';
import { GraphicsMenu } from '../ui/GraphicsMenu';
import { MenuNavigator } from '../ui/MenuNavigator';
import { AutopilotController } from '../vehicle/AutopilotController';
import { CruiseController, runCruiseControllerProbe } from '../vehicle/CruiseController';
import { Vehicle } from '../vehicle/Vehicle';
import { Odometer, runOdometerProbe } from '../vehicle/Odometer';
import type { VehicleControls } from '../vehicle/VehicleControls';
import { runSpeedCalibrationProbe, runVehiclePhysicsProbe } from '../vehicle/VehiclePhysicsProbe';
import { runTransmissionProbe } from '../vehicle/Transmission';
import { InfiniteWorld } from '../world/InfiniteWorld';
import { Atmosphere } from '../world/Atmosphere';
import { proceduralVegetationFactory } from '../world/ProceduralVegetationFactory';
import { updateWaterTime } from '../world/WorldMaterials';
import { runRegionScheduleProbe, type SpecialWorldRegionType } from '../world/WorldRegionDirector';
import type { ActiveRoadsideLandmarkType } from '../world/roadside/RoadsideLandmarkTypes';
import { runRoadsideLandmarkScheduleProbe } from '../world/roadside/RoadsideLandmarkDirector';
import { CameraController } from './CameraController';
import { createVehicleEnvironment } from './VehicleEnvironment';
import { getNormalizedSpeedEffect, runSpeedEffectsProbe, SpeedStreakPass } from './SpeedEffects';

export class Game {
  private readonly scene = new Scene();
  private readonly renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  private readonly camera = new PerspectiveCamera(CONFIG.camera.baseFov, innerWidth / innerHeight, 0.1, CONFIG.camera.far);
  private settings: GraphicsSettings = loadGraphicsSettings();
  private readonly world = new InfiniteWorld();
  private readonly vehicle = new Vehicle(this.world.road);
  private readonly odometer = new Odometer(this.vehicle.position);
  private readonly atmosphere = new Atmosphere(this.scene, GRAPHICS_PROFILES.medium);
  private readonly cameraController = new CameraController(this.camera, this.world.road);
  private readonly autopilot = new AutopilotController(this.world.road);
  private readonly cruise = new CruiseController();
  private readonly audio = new AudioEngine();
  private readonly vehicleAudioState: VehicleAudioState = { speedMps:0,rpm:900,gear:1,throttle:0,brake:0,
    steering:0,longitudinalAcceleration:0,longitudinalSlip:0,lateralSlip:0,suspensionTravel:0,listenerSide:0,surface:'asphalt' };
  private readonly backfireEvent: BackfireEvent = { intensity:0,rpm:900,gear:1,shiftDirection:1 };
  private readonly audioListenerVector = new Vector3();
  private readonly audioVehicleRight = new Vector3();
  private readonly ui: UI;
  private readonly music: MusicPlayer;
  private readonly graphicsMenu: GraphicsMenu;
  private readonly menuNavigation: MenuNavigator;
  private readonly input: InputManager;
  private readonly composer = new EffectComposer(this.renderer);
  private readonly renderPass = new RenderPass(this.scene, this.camera);
  private readonly bloomPass = new UnrealBloomPass(new Vector2(innerWidth, innerHeight), .22, .35, .87);
  private readonly ssaoPass = new SSAOPass(this.scene, this.camera, innerWidth, innerHeight);
  private readonly fxaaPass = new ShaderPass(FXAAShader);
  private readonly speedStreakPass = new SpeedStreakPass();
  private readonly autopilotControl: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  private readonly debugInspection = import.meta.env.DEV && new URLSearchParams(location.search).has('debugDistance');
  private readonly stabilityDiagnostics = new URLSearchParams(location.search).has('stabilityTest');
  private started = false;
  private debugEnabled = false;
  private vegetationDebugEnabled = false;
  private lastTime = performance.now();
  private accumulator = 0;
  private diagnosticsTimer = 0;
  private smoothedFps = 60;
  private worldInvariantFailures = 0;
  private physicsStepsSinceDiagnostics = 0;
  private physicsFps = 60;
  private chunkGenerationMs = 0;
  private wasOnRoad = true;
  private maxFrameTimeMs = 0;
  private lastMaxFrameTimeMs = 0;
  private readonly lastBass: BassAnalysis = {
    energy: 0, fastEnergy: 0, slowEnergy: 0, rollingAverage: 0, threshold: .04,
    hit: false, hitStrength: 0, cooldown: 0, secondsSinceHit: 0,
    audioContextState: 'unavailable', playing: false, reset: false
  };

  constructor(root: HTMLElement) {
    const query = new URLSearchParams(location.search);
    const debugDistance = Number(query.get('debugDistance'));
    const debugLateralValue = query.get('debugLateral');
    const debugLateral = Number(debugLateralValue);
    if (import.meta.env.DEV && Number.isFinite(debugDistance) && debugDistance > 0) {
      if (debugLateralValue !== null && Number.isFinite(debugLateral)) this.vehicle.placeForInspection(debugDistance, debugLateral);
      else this.vehicle.reset(debugDistance);
    }
    this.odometer.sync(this.vehicle.position);
    this.ui = new UI(root, { dispatch: (action, value) => this.handleGameAction(action, value) });
    this.ui.setMuted(this.audio.muted);
    this.music = new MusicPlayer(root);
    this.input = new InputManager({
      dispatch: (action, value, valueY, dt) => this.handleGameAction(action, value, valueY, dt),
      isMenuOpen: () => this.isMenuOpen()
    });
    this.graphicsMenu = new GraphicsMenu(root, (settings, heavy) => this.applyGraphics(settings, heavy),
      (gamepadSettings) => this.input.setGamepadSettings(gamepadSettings));
    this.input.setGamepadSettings(this.graphicsMenu.gamepadSettings);
    this.settings = this.graphicsMenu.settings;
    this.menuNavigation = new MenuNavigator(() => this.graphicsMenu.isOpen()
      ? this.graphicsMenu.element : this.ui.isStartScreenOpen() ? this.ui.getStartMenuRoot() : null);
    this.input.bindTouch(this.ui.steering, this.ui.throttle, this.ui.brake);
    this.setupScene();
    if (import.meta.env.DEV && query.has('vehicleSilhouette')) this.vehicle.setVehicleSilhouette(true);
    const host = document.getElementById('canvas-host');
    if (!host) throw new Error('Canvas host missing');
    host.appendChild(this.renderer.domElement);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.ssaoPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.speedStreakPass);
    this.composer.addPass(this.fxaaPass);
    this.cameraController.bindOrbitControls(this.renderer.domElement);
    this.applyGraphics(this.settings, true);
    this.world.update(this.vehicle.roadDistance, true);
    this.cameraController.snapTo(this.vehicle);
    this.world.updateCameraLods(this.camera.position, true);
    const diagnostics = this.world.getDebugStats();
    this.renderer.domElement.dataset.chunks = diagnostics.chunks.toString();
    this.renderer.domElement.dataset.sceneObjects = diagnostics.sceneObjects.toString();
    if (new URLSearchParams(location.search).has('stabilityTest')) {
      const passed = this.world.runStreamingProbe();
      this.world.update(this.vehicle.roadDistance, true);
      this.renderer.domElement.dataset.streamingProbe = passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.streamingProbeFailure = this.world.getLastProbeFailure();
      const chunkLeak = this.world.runChunkLeakProbe();
      this.world.update(this.vehicle.roadDistance, true);
      this.renderer.domElement.dataset.chunkLeakProbe = chunkLeak.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.chunkLeakResults = JSON.stringify(chunkLeak);
      this.renderer.domElement.dataset.frameRateProbe = this.runFrameRateProbe() ? 'passed' : 'failed';
      this.renderer.domElement.dataset.cameraProbe = this.cameraController.runStabilityProbe() ? 'passed' : 'failed';
      const roadGroundGap = this.world.road.getMaximumRoadGroundGap();
      this.renderer.domElement.dataset.roadGroundGap = roadGroundGap.toFixed(3);
      this.renderer.domElement.dataset.roadGroundProbe = roadGroundGap < 0.25 ? 'passed' : 'failed';
      this.renderer.domElement.dataset.roadsideSurfaceProbe = this.world.road.runRoadsideSurfaceProbe() ? 'passed' : 'failed';
      this.renderer.domElement.dataset.cruiseProbe = runCruiseControllerProbe() ? 'passed' : 'failed';
      this.renderer.domElement.dataset.transmissionProbe = runTransmissionProbe() ? 'passed' : 'failed';
      this.renderer.domElement.dataset.audioMixProbe = runAudioMixProbe() ? 'passed' : 'failed';
      const physicsResults = runVehiclePhysicsProbe();
      this.renderer.domElement.dataset.physicsProbe = Object.values(physicsResults).every(Boolean) ? 'passed' : 'failed';
      this.renderer.domElement.dataset.physicsResults = JSON.stringify(physicsResults);
      const speedCalibration = runSpeedCalibrationProbe();
      this.renderer.domElement.dataset.speedCalibrationProbe = speedCalibration.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.speedCalibrationResults = JSON.stringify(speedCalibration);
      const odometerProbe = runOdometerProbe();
      this.renderer.domElement.dataset.odometerProbe = odometerProbe.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.odometerResults = JSON.stringify(odometerProbe);
      this.renderer.domElement.dataset.densityStabilityProbe = this.world.runDensityStabilityProbe() ? 'passed' : 'failed';
      const speedEffectsProbe = runSpeedEffectsProbe();
      this.renderer.domElement.dataset.speedEffectsProbe = speedEffectsProbe.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.speedEffectsResults = JSON.stringify(speedEffectsProbe);
      const regionProbe = runRegionScheduleProbe(CONFIG.seed);
      this.renderer.domElement.dataset.regionScheduleProbe = regionProbe.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.regionScheduleResults = JSON.stringify(regionProbe);
      const landmarkProbe = runRoadsideLandmarkScheduleProbe(CONFIG.seed, this.world.road.regions);
      this.renderer.domElement.dataset.landmarkScheduleProbe = landmarkProbe.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.landmarkScheduleResults = JSON.stringify(landmarkProbe);
      this.renderer.domElement.dataset.bridgeSurfaceProbe = this.world.road.runBridgeSurfaceProbe() ? 'passed' : 'failed';
      this.renderer.domElement.dataset.riverCorridorProbe = this.world.road.runRiverCorridorProbe() ? 'passed' : 'failed';
      this.renderer.domElement.dataset.regionContinuityProbe = this.world.road.runRegionContinuityProbe() ? 'passed' : 'failed';
      const gamepadProbe = runGamepadInputProbe();
      this.renderer.domElement.dataset.gamepadInputProbe = gamepadProbe.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.gamepadInputResults = JSON.stringify(gamepadProbe);
    }
    if (import.meta.env.DEV && query.has('regionTest')) {
      const lifecycle = this.world.runRegionLifecycleProbe();
      this.renderer.domElement.dataset.regionLifecycleProbe = lifecycle.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.regionLifecycleResults = JSON.stringify(lifecycle);
      const landmarkLifecycle = this.world.runRoadsideLandmarkLifecycleProbe();
      this.renderer.domElement.dataset.landmarkLifecycleProbe = landmarkLifecycle.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.landmarkLifecycleResults = JSON.stringify(landmarkLifecycle);
    }
    addEventListener('resize', this.onResize);
    addEventListener('pagehide', () => this.odometer.flush());
    this.onResize();
    requestAnimationFrame(this.frame);
  }

  private setupScene(): void {
    this.scene.add(this.world.group, this.vehicle.group);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene.environment = createVehicleEnvironment(this.renderer);
    this.world.setQuality(GRAPHICS_PROFILES.medium);
  }

  private applyGraphics(settings: GraphicsSettings, heavy: boolean): void {
    this.settings = settings;
    this.vehicle.setBodyColor(settings.vehicleColor);
    this.renderer.shadowMap.enabled = settings.shadows;
    this.camera.far = settings.drawDistance + 220;
    this.camera.updateProjectionMatrix();
    this.atmosphere.applySettings(settings);
    this.cameraController.setEffects(settings);
    this.ssaoPass.enabled = settings.ambientOcclusion;
    this.ssaoPass.kernelRadius = 8;
    this.ssaoPass.minDistance = .003;
    this.ssaoPass.maxDistance = .12;
    this.bloomPass.enabled = settings.bloom;
    this.fxaaPass.enabled = settings.antiAliasing;
    if (heavy) this.world.setManualSettings(settings);
    this.onResize();
  }

  private isMenuOpen(): boolean { return this.ui.isStartScreenOpen() || this.graphicsMenu.isOpen(); }

  private handleGameAction(action: GameAction, value = 0, valueY = 0, dt = 0): void {
    if (action === 'menuConfirm' || action === 'menuUp' || action === 'menuDown'
      || action === 'menuLeft' || action === 'menuRight') { this.menuNavigation.handle(action); return; }
    if (action === 'menuBack') {
      if (this.graphicsMenu.isOpen()) { this.graphicsMenu.close(); this.blurFocusedUi(); this.accumulator = 0; }
      else this.ui.closeStartControls();
      return;
    }
    if (action === 'pause') {
      if (this.ui.isStartScreenOpen()) { this.startFromMenu(); return; }
      if (this.graphicsMenu.isOpen()) { this.graphicsMenu.close(); this.blurFocusedUi(); }
      else { this.graphicsMenu.open(); requestAnimationFrame(() => this.menuNavigation.focusFirst()); }
      this.accumulator = 0; return;
    }
    if (action === 'start') { this.startFromMenu(); return; }
    if (action === 'openGraphics') {
      this.graphicsMenu.open(); requestAnimationFrame(() => this.menuNavigation.focusFirst()); this.accumulator = 0; return;
    }
    if (action === 'autopilot') this.toggleAuto();
    else if (action === 'recover') this.reset();
    else if (action === 'mute') this.toggleMute();
    else if (action === 'camera') this.cameraController.toggle(this.vehicle);
    else if (action === 'cruiseToggle') this.toggleCruise();
    else if (action === 'cruiseUp') this.cruise.adjustTargetKph(CONFIG.cruise.stepKph);
    else if (action === 'cruiseDown') this.cruise.adjustTargetKph(-CONFIG.cruise.stepKph);
    else if (action === 'cruiseSet') this.cruise.setTargetKph(value);
    else if (action === 'musicPrevious') this.music.previousTrack();
    else if (action === 'musicNext') this.music.nextTrack();
    else if (action === 'orbitCamera') this.cameraController.applyGamepadOrbit(value, valueY, dt);
    else if (action === 'toggleDebug') this.toggleDebug();
    else if (action === 'toggleVegetationDebug') this.toggleVegetationDebug();
    else if (action === 'toggleFreeCamera') this.cameraController.toggleFreeCamera(this.vehicle);
    else if (action === 'toggleVehicleWireframe') this.toggleVehicleWireframe();
    else if (action === 'jumpFields') this.jumpToRegion('fields');
    else if (action === 'jumpCoast') this.jumpToRegion('coast');
    else if (action === 'jumpRiver') this.jumpToRegion('river_bridge');
    else if (action === 'jumpGas') this.jumpToLandmark('gas_station');
    else if (action === 'jumpRest') this.jumpToLandmark('rest_area');
    else if (action === 'jumpOverlook') this.jumpToLandmark('scenic_overlook');
    else if (action === 'jumpFarm') this.jumpToLandmark('farm');
    else if (action === 'jumpDiner') this.jumpToLandmark('diner_motel');
    else if (action === 'jumpUtility') this.jumpToLandmark('utility_area');
  }

  private startFromMenu(): void {
    this.ui.hideStartScreen(); this.blurFocusedUi(); this.accumulator = 0;
    if (!this.started) void this.start();
  }

  private blurFocusedUi(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    document.querySelectorAll('.gamepad-focus').forEach((element) => element.classList.remove('gamepad-focus'));
  }

  private async start(): Promise<void> {
    this.started = true;
    this.autopilot.enabled = !this.debugInspection;
    if (this.autopilot.enabled) {
      this.cruise.enable();
      this.copyControl(this.autopilotControl, this.autopilot.update(this.vehicle, this.cruise.targetSpeedMps));
    }
    this.cameraController.snapTo(this.vehicle);
    await this.audio.start();
  }

  private toggleAuto(): void {
    this.autopilot.enabled = !this.autopilot.enabled;
    if (this.autopilot.enabled) {
      this.cruise.enable();
      this.copyControl(this.autopilotControl, this.autopilot.update(this.vehicle, this.cruise.targetSpeedMps));
    }
  }
  private toggleCruise(): void {
    if (this.autopilot.enabled || this.cruise.enabled) {
      this.autopilot.enabled = false;
      this.cruise.disable();
    } else {
      this.cruise.enable();
    }
  }
  private toggleMute(): void { this.ui.setMuted(this.audio.toggleMute()); }
  private jumpToRegion(type: SpecialWorldRegionType): void {
    if (!import.meta.env.DEV) return;
    const region = this.world.road.regions.nextSpecial(this.vehicle.roadDistance, type);
    const target = type === 'river_bridge'
      ? Math.max(region.startDistance, region.bridgeStart - 220)
      : region.startDistance + region.transitionDistance + 120;
    this.vehicle.reset(target);
    this.odometer.sync(this.vehicle.position);
    this.world.update(target, true);
    this.cameraController.snapTo(this.vehicle);
    this.world.updateCameraLods(this.camera.position, true);
    this.accumulator = 0;
  }
  private jumpToLandmark(type: ActiveRoadsideLandmarkType): void {
    if (!import.meta.env.DEV) return;
    const landmark = this.world.road.landmarks.next(this.vehicle.roadDistance, type);
    const target = Math.max(0, landmark.roadDistance - 180);
    this.vehicle.reset(target); this.odometer.sync(this.vehicle.position); this.world.update(target, true);
    this.cameraController.snapTo(this.vehicle); this.world.updateCameraLods(this.camera.position, true); this.accumulator = 0;
  }
  private toggleDebug(): void {
    this.debugEnabled = !this.debugEnabled;
    this.ui.setDebug(this.debugEnabled || this.vegetationDebugEnabled);
    this.world.setDebugEnabled(import.meta.env.DEV && this.debugEnabled);
    this.atmosphere.setDebugEnabled(import.meta.env.DEV && this.debugEnabled);
  }
  private toggleVegetationDebug(): void {
    if (!import.meta.env.DEV) return;
    this.vegetationDebugEnabled = !this.vegetationDebugEnabled;
    this.ui.setDebug(this.debugEnabled || this.vegetationDebugEnabled);
  }
  private toggleVehicleWireframe(): void {
    if (!import.meta.env.DEV) return;
    this.renderer.domElement.dataset.vehicleWireframe = this.vehicle.toggleVehicleWireframe() ? 'on' : 'off';
  }
  private reset(): void {
    this.vehicle.reset();
    this.odometer.sync(this.vehicle.position);
    this.world.update(this.vehicle.roadDistance, true);
    this.cameraController.snapTo(this.vehicle);
    this.world.updateCameraLods(this.camera.position, true);
    this.accumulator = 0;
  }

  private frame = (time: number): void => {
    requestAnimationFrame(this.frame);
    const rawDelta = Math.max(0, (time - this.lastTime) / 1000);
    const frameDelta = Math.min(CONFIG.physics.maxFrameDelta, rawDelta);
    this.lastTime = time;
    this.maxFrameTimeMs = Math.max(this.maxFrameTimeMs, rawDelta * 1000);
    this.smoothedFps += ((rawDelta > 0 ? 1 / rawDelta : 60) - this.smoothedFps) * 0.08;
    this.input.pollGamepad(frameDelta);
    const gamepad = this.input.getGamepadDebugState();
    this.ui.setInputDevice(gamepad.lastInputDevice, gamepad.family);
    this.ui.setControlHints(this.graphicsMenu.gamepadSettings.controlHints);
    this.graphicsMenu.updateGamepadStatus(gamepad);

    if (this.started && !this.graphicsMenu.isOpen()) {
      this.accumulator += frameDelta;
      while (this.accumulator >= CONFIG.physics.fixedDt) {
        this.physicsStep(CONFIG.physics.fixedDt);
        this.accumulator -= CONFIG.physics.fixedDt;
      }
    }
    this.vehicle.updateRender(this.started && !this.graphicsMenu.isOpen() ? this.accumulator / CONFIG.physics.fixedDt : 1);
    const worldStart = performance.now();
    this.world.update(this.vehicle.roadDistance);
    const worldElapsed = performance.now() - worldStart;
    if (worldElapsed > .05) this.chunkGenerationMs = Math.max(worldElapsed, this.world.getLastChunkBuildMs());
    const bass = this.music.updateBass(frameDelta);
    Object.assign(this.lastBass, bass);
    this.cameraController.update(frameDelta, this.vehicle, bass);
    // One chunk per frame keeps LOD work bounded while every individual
    // vegetation instance is classified by real camera distance.
    this.world.updateCameraLods(this.camera.position);
    this.atmosphere.update(this.vehicle.renderPosition, frameDelta);
    this.renderer.toneMappingExposure = this.atmosphere.exposure;
    this.vehicle.updateLighting(this.atmosphere.getNightFactor(), this.settings);
    this.world.updateRoadsideLighting(this.atmosphere.getNightFactor());
    proceduralVegetationFactory.updateWind(time * 0.001);
    updateWaterTime(time * 0.001);
    this.audio.setPaused(this.graphicsMenu.isOpen());
    this.vehicle.getAudioState(this.vehicleAudioState);
    this.audioListenerVector.subVectors(this.camera.position, this.vehicle.renderPosition).normalize();
    this.vehicle.getRightVector(this.audioVehicleRight);
    this.vehicleAudioState.listenerSide = this.audioListenerVector.dot(this.audioVehicleRight);
    this.audio.update(this.vehicleAudioState, frameDelta);
    const odometer = this.odometer.state;
    this.ui.update(this.vehicle.speed, this.autopilot.enabled, this.cruise.state, this.vehicle.gear, this.vehicle.rpm,
      odometer.tripMeters, odometer.totalMeters);
    const speedEffect = getNormalizedSpeedEffect(this.vehicle.speed);
    this.speedStreakPass.update(frameDelta, speedEffect, this.settings.speedStreaks,
      this.settings.speedEffectsMaster, this.camera.aspect);
    this.updateDiagnostics(frameDelta);
    this.renderer.info.reset();
    this.composer.render(frameDelta);
  };

  private physicsStep(dt: number): void {
    this.physicsStepsSinceDiagnostics++;
    const manual = this.input.update(dt);
    if (manual.brake > 0.15) {
      this.autopilot.enabled = false;
      this.cruise.disable();
    } else if (this.autopilot.enabled && Math.abs(manual.steering) > 0.15) {
      this.autopilot.enabled = false;
    }
    let control: VehicleControls;
    if (this.autopilot.enabled) {
      this.copyControl(this.autopilotControl, this.autopilot.update(this.vehicle, this.cruise.targetSpeedMps));
      this.cruise.accelerating = manual.throttle > 0.08;
      if (this.cruise.accelerating) {
        this.autopilotControl.throttle = Math.max(this.autopilotControl.throttle, manual.throttle);
        this.autopilotControl.brake = 0;
      }
      control = this.autopilotControl;
    } else {
      control = this.cruise.update(this.vehicle, manual);
    }
    this.vehicle.update(dt, control);
    if (this.wasOnRoad && !this.vehicle.onRoad) this.input.pulseHaptic(.24, 85);
    this.wasOnRoad = this.vehicle.onRoad;
    this.odometer.record(this.vehicle.position);
    if (this.vehicle.consumeBackfireEvent(this.backfireEvent)) this.audio.triggerBackfire(this.backfireEvent);

    if (Math.abs(this.vehicle.position.z) > CONFIG.world.floatingOriginThreshold) {
      const deltaZ = -this.vehicle.position.z;
      this.world.shiftOrigin(deltaZ, this.vehicle.roadDistance);
      this.vehicle.shiftOrigin(deltaZ);
      this.odometer.sync(this.vehicle.position);
      this.cameraController.shiftOrigin(deltaZ);
    }
  }

  private updateDiagnostics(dt: number): void {
    this.diagnosticsTimer += dt;
    if (this.diagnosticsTimer < 0.25) return;
    const diagnosticsWindow = this.diagnosticsTimer;
    this.diagnosticsTimer = 0;
    this.physicsFps = this.physicsStepsSinceDiagnostics / Math.max(.001, diagnosticsWindow);
    this.physicsStepsSinceDiagnostics = 0;
    this.lastMaxFrameTimeMs = this.maxFrameTimeMs;
    this.maxFrameTimeMs = 0;
    const cameraState = this.cameraController.getDebugState();
    const gamepad = this.input.getGamepadDebugState();
    const streakState = this.speedStreakPass.getDebugState();
    this.renderer.domElement.dataset.fps = this.smoothedFps.toFixed(1);
    this.renderer.domElement.dataset.frameTime = (1000 / Math.max(1, this.smoothedFps)).toFixed(2);
    this.renderer.domElement.dataset.maxFrameTime = this.lastMaxFrameTimeMs.toFixed(2);
    this.renderer.domElement.dataset.physicsFps = this.physicsFps.toFixed(1);
    this.renderer.domElement.dataset.bassEnergy = this.lastBass.energy.toFixed(4);
    this.renderer.domElement.dataset.bassFastEnergy = this.lastBass.fastEnergy.toFixed(4);
    this.renderer.domElement.dataset.bassSlowEnergy = this.lastBass.slowEnergy.toFixed(4);
    this.renderer.domElement.dataset.bassAverage = this.lastBass.rollingAverage.toFixed(4);
    this.renderer.domElement.dataset.bassThreshold = this.lastBass.threshold.toFixed(4);
    this.renderer.domElement.dataset.bassHit = this.lastBass.hit ? 'true' : 'false';
    this.renderer.domElement.dataset.bassCooldown = this.lastBass.cooldown.toFixed(3);
    this.renderer.domElement.dataset.bassSecondsSinceHit = this.lastBass.secondsSinceHit.toFixed(3);
    this.renderer.domElement.dataset.bassPulseStrength = cameraState.bassPulseStrength.toFixed(4);
    this.renderer.domElement.dataset.bassCameraOffset = cameraState.bassCameraOffset.toFixed(4);
    this.renderer.domElement.dataset.gamepadConnected = gamepad.connected ? 'true' : 'false';
    this.renderer.domElement.dataset.gamepadId = gamepad.id;
    this.renderer.domElement.dataset.gamepadLeftStickX = gamepad.leftStickX.toFixed(3);
    this.renderer.domElement.dataset.gamepadRightStickX = gamepad.rightStickX.toFixed(3);
    this.renderer.domElement.dataset.gamepadRightStickY = gamepad.rightStickY.toFixed(3);
    this.renderer.domElement.dataset.gamepadThrottle = gamepad.throttle.toFixed(3);
    this.renderer.domElement.dataset.gamepadBrake = gamepad.brake.toFixed(3);
    this.renderer.domElement.dataset.gamepadSteering = gamepad.steering.toFixed(3);
    this.renderer.domElement.dataset.lastInputDevice = gamepad.lastInputDevice;
    this.renderer.domElement.dataset.gameAction = gamepad.lastAction;
    this.renderer.domElement.dataset.focusedUiElement = this.menuNavigation.getFocusedLabel();
    this.renderer.domElement.dataset.audioContextState = this.lastBass.audioContextState;
    this.renderer.domElement.dataset.speedEffect = cameraState.speedEffect.toFixed(4);
    this.renderer.domElement.dataset.speedEffectsMaster = cameraState.speedMaster.toFixed(4);
    this.renderer.domElement.dataset.baseFov = cameraState.baseFov.toFixed(3);
    this.renderer.domElement.dataset.targetFov = cameraState.targetFov.toFixed(3);
    this.renderer.domElement.dataset.currentFov = this.camera.fov.toFixed(3);
    this.renderer.domElement.dataset.speedFovOffset = cameraState.speedFovOffset.toFixed(3);
    this.renderer.domElement.dataset.shakeAmplitude = cameraState.shakeAmplitude.toFixed(5);
    this.renderer.domElement.dataset.shakeRotation = cameraState.shakeRotation.toFixed(6);
    this.renderer.domElement.dataset.speedLagOffset = cameraState.speedCameraOffset.toFixed(4);
    this.renderer.domElement.dataset.streakIntensity = streakState.intensity.toFixed(4);
    this.renderer.domElement.dataset.streakAnimationTime = streakState.animationTime.toFixed(3);
    this.renderer.domElement.dataset.streakEnabled = streakState.enabled ? 'true' : 'false';
    // A full world traversal and vegetation fingerprint every 250 ms caused
    // periodic main-thread stalls during normal driving. Keep the expensive
    // diagnostics exclusively for visible debug modes and automated probes.
    if (!this.debugEnabled && !this.vegetationDebugEnabled && !this.stabilityDiagnostics) return;
    const stats = this.world.getDebugStats();
    const shadowState = this.atmosphere.getDebugState();
    const region = this.world.road.regions.sample(this.vehicle.roadDistance);
    const nextRegion = this.world.road.regions.nextSpecial(this.vehicle.roadDistance);
    const nextFields = this.world.road.regions.nextSpecial(this.vehicle.roadDistance, 'fields');
    const nextCoast = this.world.road.regions.nextSpecial(this.vehicle.roadDistance, 'coast');
    const nextRiverBridge = this.world.road.regions.nextSpecial(this.vehicle.roadDistance, 'river_bridge');
    const landmark = this.world.getRoadsideLandmarkDebug(this.vehicle.roadDistance);
    if (!this.world.hasChunk(this.vehicle.currentChunkIndex)) this.worldInvariantFailures++;
    const cameraDistance = this.camera.position.distanceTo(this.vehicle.renderPosition);
    this.renderer.domElement.dataset.progress = this.vehicle.roadDistance.toFixed(1);
    this.renderer.domElement.dataset.currentChunk = this.vehicle.currentChunkIndex.toString();
    this.renderer.domElement.dataset.activeRange = `${stats.activeStart}:${stats.activeEnd}`;
    this.renderer.domElement.dataset.lateral = this.vehicle.lateralDistance.toFixed(2);
    this.renderer.domElement.dataset.cameraDistance = cameraDistance.toFixed(2);
    this.renderer.domElement.dataset.positionX = this.vehicle.position.x.toFixed(3);
    this.renderer.domElement.dataset.positionY = this.vehicle.position.y.toFixed(3);
    this.renderer.domElement.dataset.positionZ = this.vehicle.position.z.toFixed(3);
    this.renderer.domElement.dataset.onPavedSurface = this.vehicle.onRoad ? 'true' : 'false';
    this.renderer.domElement.dataset.heading = this.vehicle.heading.toFixed(5);
    this.renderer.domElement.dataset.steeringAngle = this.vehicle.steeringAngle.toFixed(5);
    this.renderer.domElement.dataset.speed = this.vehicle.speed.toFixed(3);
    this.renderer.domElement.dataset.originOffset = stats.originOffsetZ.toFixed(2);
    this.renderer.domElement.dataset.orbitYaw = cameraState.orbitYaw.toFixed(4);
    this.renderer.domElement.dataset.orbitPitch = cameraState.orbitPitch.toFixed(4);
    this.renderer.domElement.dataset.vegetationInstances = stats.vegetationInstances.toString();
    this.renderer.domElement.dataset.treesNear = stats.treesNear.toString();
    this.renderer.domElement.dataset.treesMid = stats.treesMid.toString();
    this.renderer.domElement.dataset.treesFar = stats.treesFar.toString();
    this.renderer.domElement.dataset.shrubs = stats.shrubs.toString();
    this.renderer.domElement.dataset.grassPlants = stats.grassPlants.toString();
    this.renderer.domElement.dataset.ferns = stats.ferns.toString();
    this.renderer.domElement.dataset.vegetationLayout = stats.vegetationLayoutFingerprint.toString();
    this.renderer.domElement.dataset.carTriangles = this.vehicle.getVisualTriangleCount().toString();
    this.renderer.domElement.dataset.carBodyTriangles = this.vehicle.getBodyTriangleCount().toString();
    this.renderer.domElement.dataset.sunOffset = `${(shadowState.sun.x - shadowState.target.x).toFixed(2)},${(shadowState.sun.y - shadowState.target.y).toFixed(2)},${(shadowState.sun.z - shadowState.target.z).toFixed(2)}`;
    this.renderer.domElement.dataset.shadowBounds = shadowState.bounds;
    this.renderer.domElement.dataset.worldInvariantFailures = this.worldInvariantFailures.toString();
    this.renderer.domElement.dataset.pooledChunks = stats.pooledChunks.toString();
    this.renderer.domElement.dataset.sceneObjects = stats.sceneObjects.toString();
    this.renderer.domElement.dataset.oldestActiveChunk = stats.oldestActiveChunk.toString();
    this.renderer.domElement.dataset.newestActiveChunk = stats.newestActiveChunk.toString();
    this.renderer.domElement.dataset.expectedActiveChunks = stats.expectedActiveChunks.toString();
    // Road, terrain and vegetation are owned by the same WorldChunk lifecycle.
    // Separate labels make this invariant explicit in automated diagnostics.
    this.renderer.domElement.dataset.activeRoadChunks = stats.chunks.toString();
    this.renderer.domElement.dataset.activeTerrainChunks = stats.chunks.toString();
    this.renderer.domElement.dataset.activeVegetationChunks = stats.chunks.toString();
    this.renderer.domElement.dataset.drawCalls = this.renderer.info.render.calls.toString();
    this.renderer.domElement.dataset.renderTriangles = this.renderer.info.render.triangles.toString();
    this.renderer.domElement.dataset.fps = this.smoothedFps.toFixed(1);
    this.renderer.domElement.dataset.frameTime = (1000 / Math.max(1, this.smoothedFps)).toFixed(2);
    this.renderer.domElement.dataset.maxFrameTime = this.lastMaxFrameTimeMs.toFixed(2);
    this.renderer.domElement.dataset.physicsFps = this.physicsFps.toFixed(1);
    this.renderer.domElement.dataset.chunkGenerationMs = this.chunkGenerationMs.toFixed(2);
    this.renderer.domElement.dataset.geometries = this.renderer.info.memory.geometries.toString();
    this.renderer.domElement.dataset.textures = this.renderer.info.memory.textures.toString();
    this.renderer.domElement.dataset.roadsideFeatures = stats.roadsideFeatures.toString();
    this.renderer.domElement.dataset.currentLandmark = landmark.currentType;
    this.renderer.domElement.dataset.landmarkId = landmark.landmarkId.toString();
    this.renderer.domElement.dataset.landmarkVariant = landmark.variantId.toString();
    this.renderer.domElement.dataset.landmarkDistance = landmark.roadDistance.toFixed(1);
    this.renderer.domElement.dataset.nextLandmarkType = landmark.nextType;
    this.renderer.domElement.dataset.distanceToNextLandmark = landmark.distanceToNext.toFixed(1);
    this.renderer.domElement.dataset.activeLandmarks = landmark.active.toString();
    this.renderer.domElement.dataset.landmarkLights = landmark.lights.toString();
    this.renderer.domElement.dataset.landmarkDrawCalls = landmark.drawCalls.toString();
    this.renderer.domElement.dataset.currentRegion = region.type;
    this.renderer.domElement.dataset.regionId = region.regionId.toString();
    this.renderer.domElement.dataset.regionStart = region.startDistance.toFixed(1);
    this.renderer.domElement.dataset.regionEnd = region.endDistance.toFixed(1);
    this.renderer.domElement.dataset.regionProgress = region.localT.toFixed(4);
    this.renderer.domElement.dataset.nextSpecialRegion = nextRegion.type;
    this.renderer.domElement.dataset.distanceToNextRegion = Math.max(0, nextRegion.startDistance - this.vehicle.roadDistance).toFixed(1);
    this.renderer.domElement.dataset.distanceToNextFields = Math.max(0, nextFields.startDistance - this.vehicle.roadDistance).toFixed(1);
    this.renderer.domElement.dataset.distanceToNextCoast = Math.max(0, nextCoast.startDistance - this.vehicle.roadDistance).toFixed(1);
    this.renderer.domElement.dataset.distanceToNextRiverBridge = Math.max(0, nextRiverBridge.startDistance - this.vehicle.roadDistance).toFixed(1);
    this.renderer.domElement.dataset.bridgeSections = stats.bridgeSections.toString();
    this.renderer.domElement.dataset.cruiseEnabled = this.cruise.enabled ? 'true' : 'false';
    this.renderer.domElement.dataset.cruiseTargetKph = this.cruise.targetKph.toString();
    this.renderer.domElement.dataset.cruiseAccelerating = this.cruise.accelerating ? 'true' : 'false';
    this.renderer.domElement.dataset.gear = this.vehicle.gear.toString();
    this.renderer.domElement.dataset.rpm = Math.round(this.vehicle.rpm).toString();
    this.renderer.domElement.dataset.renderScale = String(this.settings.renderScale);
    this.renderer.domElement.dataset.drawDistance = String(this.settings.drawDistance);
    this.renderer.domElement.dataset.shadowResolution = String(this.settings.shadowResolution);
    this.renderer.domElement.dataset.bassEnergy = this.lastBass.energy.toFixed(4);
    this.renderer.domElement.dataset.bassFastEnergy = this.lastBass.fastEnergy.toFixed(4);
    this.renderer.domElement.dataset.bassSlowEnergy = this.lastBass.slowEnergy.toFixed(4);
    this.renderer.domElement.dataset.bassAverage = this.lastBass.rollingAverage.toFixed(4);
    this.renderer.domElement.dataset.bassThreshold = this.lastBass.threshold.toFixed(4);
    this.renderer.domElement.dataset.bassHit = this.lastBass.hit ? 'true' : 'false';
    this.renderer.domElement.dataset.bassCooldown = this.lastBass.cooldown.toFixed(3);
    this.renderer.domElement.dataset.bassSecondsSinceHit = this.lastBass.secondsSinceHit.toFixed(3);
    this.renderer.domElement.dataset.bassPulseStrength = cameraState.bassPulseStrength.toFixed(4);
    this.renderer.domElement.dataset.audioContextState = this.lastBass.audioContextState;
    this.renderer.domElement.dataset.bassCameraOffset = cameraState.bassCameraOffset.toFixed(4);
    if (!this.debugEnabled && !this.vegetationDebugEnabled) return;
    if (this.vegetationDebugEnabled) {
      const triangleRange = proceduralVegetationFactory.getTriangleSummary();
      this.ui.updateDebug([
        `VEGETATION DEBUG (F7)  FPS ${this.smoothedFps.toFixed(0)}  MANUAL GRAPHICS`,
        `INSTANCES ${stats.vegetationInstances}  TREES N/M/F ${stats.treesNear}/${stats.treesMid}/${stats.treesFar}`,
        `SHRUBS ${stats.shrubs}  FERNS ${stats.ferns}  GRASS ${stats.grassPlants}`,
        `TREE TRIANGLES N ${triangleRange.nearTreeMin}-${triangleRange.nearTreeMax}`,
        `TREE TRIANGLES M ${triangleRange.midTreeMin}-${triangleRange.midTreeMax}`,
        `TREE TRIANGLES F ${triangleRange.farTreeMin}-${triangleRange.farTreeMax}`,
        `DRAWS ${this.renderer.info.render.calls}  TRIANGLES ${this.renderer.info.render.triangles}`,
        `GEOMETRIES ${this.renderer.info.memory.geometries}  TEXTURES ${this.renderer.info.memory.textures}`
      ].join('\n'));
      return;
    }
    this.ui.updateDebug([
      `RENDER ${this.smoothedFps.toFixed(0)} FPS  PHYSICS ${this.physicsFps.toFixed(0)} FPS  FRAME ${(1000/Math.max(1,this.smoothedFps)).toFixed(1)} ms  MAX ${this.lastMaxFrameTimeMs.toFixed(1)} ms`,
      `CHUNK GENERATION ${this.chunkGenerationMs.toFixed(2)} ms  SPEED ${mpsToKmh(this.vehicle.speed).toFixed(1)} km/h`,
      `POS ${this.vehicle.position.x.toFixed(1)}, ${this.vehicle.position.y.toFixed(1)}, ${this.vehicle.position.z.toFixed(1)}`,
      `ROAD ${this.vehicle.roadDistance.toFixed(1)}  CHUNK ${this.vehicle.currentChunkIndex}`,
      `REGION ${region.type.toUpperCase()} #${region.regionId}  ${(region.startDistance/1000).toFixed(1)}..${Number.isFinite(region.endDistance) ? (region.endDistance/1000).toFixed(1) : '∞'} km  ${(region.localT*100).toFixed(1)}%`,
      `NEXT ${nextRegion.type.toUpperCase()} IN ${(Math.max(0,nextRegion.startDistance-this.vehicle.roadDistance)/1000).toFixed(1)} km  BRIDGE SECTIONS ${stats.bridgeSections}`,
      `TO FIELDS ${(Math.max(0,nextFields.startDistance-this.vehicle.roadDistance)/1000).toFixed(1)} km  COAST ${(Math.max(0,nextCoast.startDistance-this.vehicle.roadDistance)/1000).toFixed(1)} km  RIVER ${(Math.max(0,nextRiverBridge.startDistance-this.vehicle.roadDistance)/1000).toFixed(1)} km`,
      `LATERAL ${this.vehicle.lateralDistance.toFixed(2)}  HEADING ${this.vehicle.heading.toFixed(3)}`,
      `STEER ${(this.vehicle.steeringAngle * 180 / Math.PI).toFixed(1)}°  YAW RATE ${this.vehicle.yawRate.toFixed(3)}`,
      `ACTIVE ROAD/TERRAIN/VEGETATION ${stats.chunks}/${stats.chunks}/${stats.chunks}`,
      `RANGE ${stats.oldestActiveChunk}..${stats.newestActiveChunk}  EXPECTED ${stats.activeStart}..${stats.activeEnd} (${stats.expectedActiveChunks})  POOL ${stats.pooledChunks}`,
      `ORIGIN Z ${stats.originOffsetZ.toFixed(1)}  VEGETATION ${stats.vegetationInstances}`,
      `LANDMARK ${landmark.currentType.toUpperCase()}  ID ${landmark.landmarkId}  VAR ${landmark.variantId}  AT ${landmark.roadDistance < 0 ? '—' : (landmark.roadDistance/1000).toFixed(2)+' km'}`,
      `NEXT LANDMARK ${landmark.nextType.toUpperCase()} IN ${(landmark.distanceToNext/1000).toFixed(1)} km  ACTIVE ${landmark.active}  LIGHTS ${landmark.lights}  DRAWS ${landmark.drawCalls}`,
      `CRUISE ${this.cruise.enabled ? 'ON' : 'OFF'}  TARGET ${this.cruise.targetKph} km/h  ${this.cruise.accelerating ? 'BOOST' : ''}`,
      `GEAR ${this.vehicle.gear}/6  RPM ${this.vehicle.rpm.toFixed(0)}`,
      `AUDIO RPM ${this.audio.debug.rpm.toFixed(0)} G${this.audio.debug.gear} THR ${this.audio.debug.throttle.toFixed(2)} LOAD ${this.audio.debug.engineLoad.toFixed(2)} EXH ${this.audio.debug.exhaustGain.toFixed(3)} INT ${this.audio.debug.intakeGain.toFixed(3)} MECH ${this.audio.debug.mechanicalGain.toFixed(3)}`,
      `AUDIO ${this.audio.debug.surface.toUpperCase()} ROAD ${this.audio.debug.roadGain.toFixed(3)} BRAKE ${this.audio.debug.brake.toFixed(2)}/${this.audio.debug.brakeGain.toFixed(3)} AIR ${this.audio.debug.airflowGain.toFixed(3)}`,
      `SLIP LONG ${this.audio.debug.longitudinalSlip.toFixed(2)} LAT ${this.audio.debug.lateralSlip.toFixed(2)} SCRUB ${this.audio.debug.scrubGain.toFixed(3)} SQUEAL ${this.audio.debug.squealGain.toFixed(3)} SUSP ${this.audio.debug.suspensionEvent?'HIT':'—'}`,
      `BACKFIRE ${this.audio.debug.backfireEvent?'EVENT':'—'} ${this.audio.debug.backfireType} I ${this.audio.debug.backfireIntensity.toFixed(2)} G ${this.audio.debug.backfireGain.toFixed(3)} CD ${this.audio.debug.backfireCooldown.toFixed(2)}`,
      `CAM ${this.camera.position.x.toFixed(1)}, ${this.camera.position.y.toFixed(1)}, ${this.camera.position.z.toFixed(1)}  D ${cameraDistance.toFixed(1)}`,
      `ORBIT yaw ${(cameraState.orbitYaw * 180 / Math.PI).toFixed(1)}° pitch ${(cameraState.orbitPitch * 180 / Math.PI).toFixed(1)}° d ${cameraState.orbitDistance.toFixed(1)}${cameraState.isUserOrbiting ? ' DRAG' : ''}`,
      `GAMEPAD ${gamepad.connected ? 'CONNECTED' : 'NOT CONNECTED'}  ${gamepad.id || '—'}  MAP ${gamepad.standardMapping ? 'STANDARD' : '—'}`,
      `PAD LX ${gamepad.leftStickX.toFixed(3)}  RX/RY ${gamepad.rightStickX.toFixed(3)}/${gamepad.rightStickY.toFixed(3)}  THR ${gamepad.throttle.toFixed(3)}  BRK ${gamepad.brake.toFixed(3)}  STEER ${gamepad.steering.toFixed(3)}`,
      `LAST INPUT ${gamepad.lastInputDevice.toUpperCase()}  ACTION ${gamepad.lastAction.toUpperCase()}  FOCUS ${this.menuNavigation.getFocusedLabel()}  HAPTICS ${gamepad.hapticsSupported ? 'YES' : 'NO'}`,
      `SUN ${shadowState.sun.x.toFixed(1)}, ${shadowState.sun.y.toFixed(1)}, ${shadowState.sun.z.toFixed(1)}  TARGET ${shadowState.target.x.toFixed(1)}, ${shadowState.target.y.toFixed(1)}, ${shadowState.target.z.toFixed(1)}`,
      `SHADOW ${shadowState.bounds}  INSPECT ${this.cameraController.isFreeCameraEnabled() ? 'ON' : 'OFF'} (F4)  WIREFRAME F6`,
      `DEV REGION JUMPS F8 FIELDS / F9 COAST / F10 RIVER_BRIDGE`,
      `DEV LANDMARK JUMPS SHIFT+1 GAS / 2 REST / 3 VIEW / 4 FARM / 5 DINER / 6 UTILITY`,
      `DRAWS ${this.renderer.info.render.calls}  TRIANGLES ${this.renderer.info.render.triangles}`,
      `SCENE OBJECTS ${stats.sceneObjects}  GEOMETRIES ${this.renderer.info.memory.geometries}  TEXTURES ${this.renderer.info.memory.textures}`,
      `RENDER ${(this.settings.renderScale*100).toFixed(0)}%  DRAW ${this.settings.drawDistance}m  SHADOW ${this.settings.shadowResolution}`,
      `BASS E ${this.lastBass.energy.toFixed(3)}  AVG ${this.lastBass.rollingAverage.toFixed(3)}  THR ${this.lastBass.threshold.toFixed(3)}  HIT ${this.lastBass.hit?'YES':'NO'}`,
      `BASS FAST ${this.lastBass.fastEnergy.toFixed(3)}  SLOW ${this.lastBass.slowEnergy.toFixed(3)}  COOLDOWN ${this.lastBass.cooldown.toFixed(2)}s  AUDIO ${this.lastBass.audioContextState}`,
      `BASS PULSE ${cameraState.bassPulseStrength.toFixed(3)}  CAMERA ${cameraState.bassCameraOffset.toFixed(3)}m  SPEED OFFSET ${cameraState.speedCameraOffset.toFixed(3)}m`,
      `SPEED FX ${mpsToKmh(this.vehicle.speed).toFixed(1)} km/h  NORMALIZED ${cameraState.speedEffect.toFixed(3)}  MASTER ${(cameraState.speedMaster*100).toFixed(0)}%`,
      `FOV BASE ${cameraState.baseFov.toFixed(1)}°  TARGET ${cameraState.targetFov.toFixed(2)}°  CURRENT ${this.camera.fov.toFixed(2)}°  OFFSET ${cameraState.speedFovOffset.toFixed(2)}°  SET ${this.settings.dynamicFov}%`,
      `SHAKE SET ${this.settings.cameraShake}%  AMPLITUDE ${(cameraState.shakeAmplitude*100).toFixed(2)}cm  ROT ${(cameraState.shakeRotation*180/Math.PI).toFixed(3)}°`,
      `LAG SET ${this.settings.highSpeedCameraLag}%  OFFSET ${cameraState.speedCameraOffset.toFixed(3)}m`,
      `STREAK SET ${this.settings.speedStreaks}%  INTENSITY ${streakState.intensity.toFixed(3)}  TIME ${streakState.animationTime.toFixed(2)}s  ${streakState.enabled?'ON':'OFF'}`,
      `CAR ${this.vehicle.getVisualTriangleCount()} TRIANGLES`
    ].join('\n'));
  }

  private copyControl(target: VehicleControls, source: VehicleControls): void {
    target.throttle = source.throttle; target.brake = source.brake; target.steering = source.steering;
  }
  private runFrameRateProbe(): boolean {
    const countSteps = (frameRate: number): number => {
      let accumulator = 0;
      let steps = 0;
      for (let frame = 0; frame < frameRate * 12; frame++) {
        accumulator += 1 / frameRate;
        while (accumulator + Number.EPSILON >= CONFIG.physics.fixedDt) {
          accumulator -= CONFIG.physics.fixedDt;
          steps++;
        }
      }
      return steps;
    };
    return countSteps(20) === countSteps(30) && countSteps(30) === countSteps(60);
  }
  private onResize = (): void => {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    const requested = devicePixelRatio * this.settings.renderScale;
    const framebufferLimit = Math.min(4096 / Math.max(1, innerWidth), 4096 / Math.max(1, innerHeight));
    const pixelRatio = Math.max(.5, Math.min(2.5, requested, framebufferLimit));
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(innerWidth, innerHeight);
    const resolution = this.fxaaPass.material.uniforms.resolution.value;
    resolution.set(1 / (innerWidth * pixelRatio), 1 / (innerHeight * pixelRatio));
  };

  getDiagnostics(): { chunks: number; sceneObjects: number; seed: number; roadDistance: number; currentChunk: number } {
    const stats = this.world.getDebugStats();
    return { chunks: stats.chunks, sceneObjects: stats.sceneObjects, seed: CONFIG.seed, roadDistance: this.vehicle.roadDistance, currentChunk: this.vehicle.currentChunkIndex };
  }
}
