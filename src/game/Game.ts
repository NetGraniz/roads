import {
  ACESFilmicToneMapping, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer
} from 'three';
import { AudioEngine, runAudioMixProbe } from '../audio/AudioEngine';
import { MusicPlayer } from '../audio/MusicPlayer';
import { CONFIG, GRAPHICS_PROFILES, IS_COARSE_POINTER, detectGraphicsQuality, type GraphicsQuality } from '../config/gameConfig';
import { mpsToKmh } from '../config/speedUnits';
import { InputManager } from '../input/InputManager';
import { UI } from '../ui/UI';
import { AutopilotController } from '../vehicle/AutopilotController';
import { CruiseController, runCruiseControllerProbe } from '../vehicle/CruiseController';
import { Vehicle } from '../vehicle/Vehicle';
import { Odometer, runOdometerProbe } from '../vehicle/Odometer';
import type { VehicleControls } from '../vehicle/VehicleControls';
import { runHighSpeedSteeringProbe, runSpeedCalibrationProbe, runVehiclePhysicsProbe } from '../vehicle/VehiclePhysicsProbe';
import { runTransmissionProbe } from '../vehicle/Transmission';
import { InfiniteWorld } from '../world/InfiniteWorld';
import { Atmosphere } from '../world/Atmosphere';
import { proceduralVegetationFactory } from '../world/ProceduralVegetationFactory';
import { CameraController } from './CameraController';
import { createVehicleEnvironment } from './VehicleEnvironment';

export class Game {
  private readonly scene = new Scene();
  private readonly renderer = new WebGLRenderer({ antialias: !IS_COARSE_POINTER, powerPreference: 'high-performance' });
  private readonly camera = new PerspectiveCamera(CONFIG.camera.baseFov, innerWidth / innerHeight, 0.1, CONFIG.camera.far);
  private quality: GraphicsQuality = detectGraphicsQuality();
  private readonly world = new InfiniteWorld();
  private readonly vehicle = new Vehicle(this.world.road);
  private readonly odometer = new Odometer(this.vehicle.position);
  private readonly atmosphere = new Atmosphere(this.scene, GRAPHICS_PROFILES[this.quality]);
  private readonly cameraController = new CameraController(this.camera, this.world.road);
  private readonly autopilot = new AutopilotController(this.world.road);
  private readonly cruise = new CruiseController();
  private readonly audio = new AudioEngine();
  private readonly ui: UI;
  private readonly input: InputManager;
  private readonly autopilotControl: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  private readonly debugInspection = import.meta.env.DEV && new URLSearchParams(location.search).has('debugDistance');
  private started = false;
  private debugEnabled = false;
  private vegetationDebugEnabled = false;
  private lastTime = performance.now();
  private accumulator = 0;
  private diagnosticsTimer = 0;
  private smoothedFps = 60;
  private worldInvariantFailures = 0;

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
    this.ui = new UI(root, {
      start: () => this.start(), toggleAuto: () => this.toggleAuto(), reset: () => this.reset(),
      toggleMute: () => this.toggleMute(), toggleCamera: () => this.cameraController.toggle(this.vehicle),
      setQuality: (quality) => this.setQuality(quality), toggleCruise: () => this.toggleCruise(),
      adjustCruise: (deltaKph) => this.cruise.adjustTargetKph(deltaKph),
      setCruiseTarget: (targetKph) => this.cruise.setTargetKph(targetKph)
    });
    new MusicPlayer(root);
    this.input = new InputManager({
      toggleAutopilot: () => this.toggleAuto(), reset: () => this.reset(), toggleMute: () => this.toggleMute(),
      toggleCamera: () => this.cameraController.toggle(this.vehicle), toggleDebug: () => this.toggleDebug(),
      toggleVegetationDebug: () => this.toggleVegetationDebug(),
      toggleFreeCamera: () => this.cameraController.toggleFreeCamera(this.vehicle),
      toggleVehicleWireframe: () => this.toggleVehicleWireframe(),
      toggleCruise: () => this.toggleCruise(), adjustCruise: (deltaKph) => this.cruise.adjustTargetKph(deltaKph)
    });
    this.input.bindTouch(this.ui.steering, this.ui.throttle, this.ui.brake);
    this.setupScene();
    if (import.meta.env.DEV && query.has('vehicleSilhouette')) this.vehicle.setVehicleSilhouette(true);
    this.ui.setQuality(this.quality);
    const host = document.getElementById('canvas-host');
    if (!host) throw new Error('Canvas host missing');
    host.appendChild(this.renderer.domElement);
    this.cameraController.bindOrbitControls(this.renderer.domElement);
    this.world.update(this.vehicle.roadDistance, true);
    this.cameraController.snapTo(this.vehicle);
    const diagnostics = this.world.getDebugStats();
    this.renderer.domElement.dataset.chunks = diagnostics.chunks.toString();
    this.renderer.domElement.dataset.sceneObjects = diagnostics.sceneObjects.toString();
    if (new URLSearchParams(location.search).has('stabilityTest')) {
      const passed = this.world.runStreamingProbe();
      this.world.update(this.vehicle.roadDistance, true);
      this.renderer.domElement.dataset.streamingProbe = passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.streamingProbeFailure = this.world.getLastProbeFailure();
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
      const steeringProbe = runHighSpeedSteeringProbe();
      this.renderer.domElement.dataset.highSpeedSteeringProbe = steeringProbe.passed ? 'passed' : 'failed';
      this.renderer.domElement.dataset.highSpeedSteeringResults = JSON.stringify(steeringProbe);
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
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene.environment = createVehicleEnvironment(this.renderer);
    this.applyQuality();
  }

  private setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    localStorage.setItem('quiet-mile-quality', quality);
    this.applyQuality();
    this.ui.setQuality(quality);
  }

  private applyQuality(): void {
    const profile = GRAPHICS_PROFILES[this.quality];
    this.renderer.shadowMap.enabled = profile.shadows;
    this.atmosphere.applyProfile(profile, this.scene);
    this.world.setQuality(profile);
    this.onResize();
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
  private toggleDebug(): void {
    if (!import.meta.env.DEV) return;
    this.debugEnabled = !this.debugEnabled;
    this.ui.setDebug(this.debugEnabled || this.vegetationDebugEnabled);
    this.world.setDebugEnabled(this.debugEnabled);
    this.atmosphere.setDebugEnabled(this.debugEnabled);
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
    this.accumulator = 0;
  }

  private frame = (time: number): void => {
    requestAnimationFrame(this.frame);
    const rawDelta = Math.max(0, (time - this.lastTime) / 1000);
    const frameDelta = Math.min(CONFIG.physics.maxFrameDelta, rawDelta);
    this.lastTime = time;
    this.smoothedFps += ((rawDelta > 0 ? 1 / rawDelta : 60) - this.smoothedFps) * 0.08;

    if (this.started) {
      this.accumulator += frameDelta;
      while (this.accumulator >= CONFIG.physics.fixedDt) {
        this.physicsStep(CONFIG.physics.fixedDt);
        this.accumulator -= CONFIG.physics.fixedDt;
      }
    }
    this.cameraController.update(frameDelta, this.vehicle);
    this.atmosphere.update(this.vehicle.position);
    proceduralVegetationFactory.updateWind(time * 0.001);
    this.audio.update(this.vehicle.speed, !this.vehicle.onRoad, this.vehicle.rpm);
    const odometer = this.odometer.state;
    this.ui.update(this.vehicle.speed, this.autopilot.enabled, this.cruise.state, this.vehicle.gear, this.vehicle.rpm,
      odometer.tripMeters, odometer.totalMeters);
    this.updateDiagnostics(frameDelta);
    this.renderer.render(this.scene, this.camera);
  };

  private physicsStep(dt: number): void {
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
    this.odometer.record(this.vehicle.position);
    const backfire = this.vehicle.consumeBackfire();
    if (backfire > 0) this.audio.triggerBackfire(backfire);

    if (Math.abs(this.vehicle.position.z) > CONFIG.world.floatingOriginThreshold) {
      const deltaZ = -this.vehicle.position.z;
      this.world.shiftOrigin(deltaZ, this.vehicle.roadDistance);
      this.vehicle.shiftOrigin(deltaZ);
      this.odometer.sync(this.vehicle.position);
      this.cameraController.shiftOrigin(deltaZ);
    }
    this.world.update(this.vehicle.roadDistance);
  }

  private updateDiagnostics(dt: number): void {
    this.diagnosticsTimer += dt;
    if (this.diagnosticsTimer < 0.25) return;
    this.diagnosticsTimer = 0;
    const stats = this.world.getDebugStats();
    const cameraState = this.cameraController.getDebugState();
    const shadowState = this.atmosphere.getDebugState();
    if (!this.world.hasChunk(this.vehicle.currentChunkIndex)) this.worldInvariantFailures++;
    const cameraDistance = this.camera.position.distanceTo(this.vehicle.position);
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
    this.renderer.domElement.dataset.drawCalls = this.renderer.info.render.calls.toString();
    this.renderer.domElement.dataset.renderTriangles = this.renderer.info.render.triangles.toString();
    this.renderer.domElement.dataset.fps = this.smoothedFps.toFixed(1);
    this.renderer.domElement.dataset.geometries = this.renderer.info.memory.geometries.toString();
    this.renderer.domElement.dataset.textures = this.renderer.info.memory.textures.toString();
    this.renderer.domElement.dataset.roadsideFeatures = stats.roadsideFeatures.toString();
    this.renderer.domElement.dataset.cruiseEnabled = this.cruise.enabled ? 'true' : 'false';
    this.renderer.domElement.dataset.cruiseTargetKph = this.cruise.targetKph.toString();
    this.renderer.domElement.dataset.cruiseAccelerating = this.cruise.accelerating ? 'true' : 'false';
    this.renderer.domElement.dataset.gear = this.vehicle.gear.toString();
    this.renderer.domElement.dataset.rpm = Math.round(this.vehicle.rpm).toString();
    if (!import.meta.env.DEV || (!this.debugEnabled && !this.vegetationDebugEnabled)) return;
    if (this.vegetationDebugEnabled) {
      const triangleRange = proceduralVegetationFactory.getTriangleSummary();
      this.ui.updateDebug([
        `VEGETATION DEBUG (F7)  FPS ${this.smoothedFps.toFixed(0)}  QUALITY ${this.quality.toUpperCase()}`,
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
      `FPS ${this.smoothedFps.toFixed(0)}  SPEED ${mpsToKmh(this.vehicle.speed).toFixed(1)} km/h`,
      `POS ${this.vehicle.position.x.toFixed(1)}, ${this.vehicle.position.y.toFixed(1)}, ${this.vehicle.position.z.toFixed(1)}`,
      `ROAD ${this.vehicle.roadDistance.toFixed(1)}  CHUNK ${this.vehicle.currentChunkIndex}`,
      `LATERAL ${this.vehicle.lateralDistance.toFixed(2)}  HEADING ${this.vehicle.heading.toFixed(3)}`,
      `STEER ${(this.vehicle.steeringAngle * 180 / Math.PI).toFixed(1)}°  YAW RATE ${this.vehicle.yawRate.toFixed(3)}`,
      `ACTIVE ${stats.activeStart}..${stats.activeEnd} (${stats.chunks})  POOL ${stats.pooledChunks}`,
      `ORIGIN Z ${stats.originOffsetZ.toFixed(1)}  VEGETATION ${stats.vegetationInstances}`,
      `ROADSIDE FEATURES ${stats.roadsideFeatures}`,
      `CRUISE ${this.cruise.enabled ? 'ON' : 'OFF'}  TARGET ${this.cruise.targetKph} km/h  ${this.cruise.accelerating ? 'BOOST' : ''}`,
      `GEAR ${this.vehicle.gear}/6  RPM ${this.vehicle.rpm.toFixed(0)}`,
      `CAM ${this.camera.position.x.toFixed(1)}, ${this.camera.position.y.toFixed(1)}, ${this.camera.position.z.toFixed(1)}  D ${cameraDistance.toFixed(1)}`,
      `ORBIT yaw ${(cameraState.orbitYaw * 180 / Math.PI).toFixed(1)}° pitch ${(cameraState.orbitPitch * 180 / Math.PI).toFixed(1)}° d ${cameraState.orbitDistance.toFixed(1)}${cameraState.isUserOrbiting ? ' DRAG' : ''}`,
      `SUN ${shadowState.sun.x.toFixed(1)}, ${shadowState.sun.y.toFixed(1)}, ${shadowState.sun.z.toFixed(1)}  TARGET ${shadowState.target.x.toFixed(1)}, ${shadowState.target.y.toFixed(1)}, ${shadowState.target.z.toFixed(1)}`,
      `SHADOW ${shadowState.bounds}  INSPECT ${this.cameraController.isFreeCameraEnabled() ? 'ON' : 'OFF'} (F4)  WIREFRAME F6`,
      `DRAWS ${this.renderer.info.render.calls}  TRIANGLES ${this.renderer.info.render.triangles}`,
      `GEOMETRIES ${this.renderer.info.memory.geometries}  TEXTURES ${this.renderer.info.memory.textures}  QUALITY ${this.quality.toUpperCase()}`,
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
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, GRAPHICS_PROFILES[this.quality].pixelRatio));
    this.renderer.setSize(innerWidth, innerHeight, false);
  };

  getDiagnostics(): { chunks: number; sceneObjects: number; seed: number; roadDistance: number; currentChunk: number } {
    const stats = this.world.getDebugStats();
    return { chunks: stats.chunks, sceneObjects: stats.sceneObjects, seed: CONFIG.seed, roadDistance: this.vehicle.roadDistance, currentChunk: this.vehicle.currentChunkIndex };
  }
}
