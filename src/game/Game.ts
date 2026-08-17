import {
  AmbientLight, Color, DirectionalLight, Fog, HemisphereLight, PerspectiveCamera,
  Scene, WebGLRenderer
} from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { CONFIG, IS_COARSE_POINTER } from '../config/gameConfig';
import { InputManager, type ControlState } from '../input/InputManager';
import { UI } from '../ui/UI';
import { AutopilotController } from '../vehicle/AutopilotController';
import { Vehicle } from '../vehicle/Vehicle';
import { InfiniteWorld } from '../world/InfiniteWorld';
import { materials } from '../world/WorldMaterials';
import { CameraController } from './CameraController';

export class Game {
  private readonly scene = new Scene();
  private readonly renderer = new WebGLRenderer({ antialias: !IS_COARSE_POINTER, powerPreference: 'high-performance' });
  private readonly camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.15, 850);
  private readonly world = new InfiniteWorld();
  private readonly vehicle = new Vehicle(this.world.road);
  private readonly cameraController = new CameraController(this.camera);
  private readonly autopilot = new AutopilotController(this.world.road);
  private readonly audio = new AudioEngine();
  private readonly ui: UI;
  private readonly input: InputManager;
  private started = false;
  private lastTime = performance.now();
  private diagnosticsTimer = 0;

  constructor(root: HTMLElement) {
    this.ui = new UI(root, {
      start: () => this.start(), toggleAuto: () => this.toggleAuto(), reset: () => this.vehicle.reset(),
      toggleMute: () => this.toggleMute(), toggleCamera: () => this.cameraController.toggle()
    });
    this.input = new InputManager({ toggleAutopilot: () => this.toggleAuto(), reset: () => this.vehicle.reset(), toggleMute: () => this.toggleMute(), toggleCamera: () => this.cameraController.toggle() });
    this.input.bindTouch(this.ui.steering, this.ui.throttle, this.ui.brake);
    this.setupScene();
    const host = document.getElementById('canvas-host');
    if (!host) throw new Error('Canvas host missing');
    host.appendChild(this.renderer.domElement);
    const diagnostics = this.world.getDebugStats();
    this.renderer.domElement.dataset.chunks = diagnostics.chunks.toString();
    this.renderer.domElement.dataset.sceneObjects = diagnostics.sceneObjects.toString();
    addEventListener('resize', this.onResize);
    this.onResize();
    requestAnimationFrame(this.frame);
  }

  private setupScene(): void {
    this.scene.background = new Color(0x9ed3df);
    this.scene.fog = new Fog(materials.fog, 125, 650);
    this.scene.add(this.world.group, this.vehicle.group);
    const hemi = new HemisphereLight(0xc9eff5, 0x526346, 2.1);
    const sun = new DirectionalLight(0xfff2cf, IS_COARSE_POINTER ? 2.2 : 2.8);
    sun.position.set(-70, 105, 38); sun.castShadow = !IS_COARSE_POINTER;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -38; sun.shadow.camera.right = 38; sun.shadow.camera.top = 38; sun.shadow.camera.bottom = -38;
    this.scene.add(hemi, sun, new AmbientLight(0xffffff, 0.18));
    this.renderer.shadowMap.enabled = !IS_COARSE_POINTER;
    this.renderer.setClearColor(0x9ed3df);
  }

  private async start(): Promise<void> { this.started = true; this.autopilot.enabled = true; await this.audio.start(); }
  private toggleAuto(): void { this.autopilot.enabled = !this.autopilot.enabled; }
  private toggleMute(): void { this.ui.setMuted(this.audio.toggleMute()); }

  private frame = (time: number): void => {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (time - this.lastTime) / 1000); this.lastTime = time;
    const manual = this.input.update();
    if (this.started) {
      if (this.autopilot.enabled && this.input.hasManualInput()) this.autopilot.enabled = false;
      const control: ControlState = this.autopilot.enabled ? this.autopilot.update(this.vehicle) : manual;
      this.vehicle.update(dt, control);
      this.world.update(this.vehicle.progress);
      this.audio.update(this.vehicle.speed, !this.vehicle.onRoad);
    }
    this.cameraController.update(dt, this.vehicle);
    this.ui.update(this.vehicle.speed, this.autopilot.enabled);
    this.diagnosticsTimer += dt;
    if (this.diagnosticsTimer >= 1) {
      this.diagnosticsTimer = 0;
      this.renderer.domElement.dataset.progress = this.vehicle.progress.toFixed(1);
    }
    this.renderer.render(this.scene, this.camera);
  };

  private onResize = (): void => {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, IS_COARSE_POINTER ? 1.5 : 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
  };

  getDiagnostics(): { chunks: number; sceneObjects: number; seed: number } {
    return { ...this.world.getDebugStats(), seed: CONFIG.seed };
  }
}
