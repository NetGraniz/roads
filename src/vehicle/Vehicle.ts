import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  Vector3
} from 'three';
import { CONFIG } from '../config/gameConfig';
import type { ControlState } from '../input/InputManager';
import type { RoadGenerator } from '../world/RoadGenerator';

const bodyMaterial = new MeshStandardMaterial({ color: 0xc76f47, roughness: 0.48, metalness: 0.12 });
const darkMaterial = new MeshStandardMaterial({ color: 0x1e2426, roughness: 0.72 });
const glassMaterial = new MeshPhysicalMaterial({ color: 0x8eb6bf, roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.68 });
const lightMaterial = new MeshStandardMaterial({ color: 0xf3e7bd, emissive: 0x5a512e, emissiveIntensity: 0.25 });

export class Vehicle {
  readonly group = new Group();
  readonly position = new Vector3();
  speed = 0;
  steering = 0;
  yaw = 0;
  progress = 0;
  lateralDistance = 0;
  onRoad = true;
  private readonly wheels: Mesh[] = [];
  private readonly frontPivots: Group[] = [];

  constructor(private readonly road: RoadGenerator) {
    this.buildModel();
    this.reset();
  }

  update(dt: number, control: ControlState): void {
    const targetSteering = control.steer * CONFIG.steeringMax * (0.45 + 0.55 * (1 - Math.min(1, Math.abs(this.speed) / CONFIG.maxSpeed)));
    const steerStep = CONFIG.steeringRate * dt;
    this.steering += Math.max(-steerStep, Math.min(steerStep, targetSteering - this.steering));

    let acceleration = control.throttle * CONFIG.acceleration;
    if (control.brake > 0) {
      if (this.speed > 0.6) acceleration -= CONFIG.braking * control.brake;
      else acceleration -= CONFIG.acceleration * 0.55 * control.brake;
    }
    acceleration -= Math.sign(this.speed) * (CONFIG.rollingResistance + CONFIG.drag * this.speed * this.speed);
    if (!this.onRoad) acceleration -= Math.sign(this.speed) * CONFIG.offroadResistance;
    this.speed = Math.max(-CONFIG.reverseSpeed, Math.min(CONFIG.maxSpeed, this.speed + acceleration * dt));
    if (!control.throttle && !control.brake && Math.abs(this.speed) < 0.08) this.speed = 0;

    const grip = this.onRoad ? 1 : 0.66;
    this.yaw += (this.speed / CONFIG.wheelbase) * Math.tan(this.steering) * grip * dt;
    this.position.x += Math.sin(this.yaw) * this.speed * dt;
    this.position.z -= Math.cos(this.yaw) * this.speed * dt;
    this.progress = Math.max(0, -this.position.z);
    const roadSample = this.road.sample(this.progress);
    this.lateralDistance = (this.position.x - roadSample.position.x) * roadSample.right.x
      + (this.position.z - roadSample.position.z) * roadSample.right.z;
    this.onRoad = Math.abs(this.lateralDistance) < CONFIG.roadWidth * 0.58;
    this.position.y = (this.onRoad ? roadSample.position.y : this.road.terrainHeight(this.position.x, this.position.z)) + 0.62;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
    this.group.rotation.z += (-this.steering * 0.055 - this.group.rotation.z) * Math.min(1, dt * 5);

    const rotation = this.speed * dt / 0.38;
    for (const wheel of this.wheels) wheel.rotation.x -= rotation;
    for (const pivot of this.frontPivots) pivot.rotation.y = this.steering;
  }

  reset(): void {
    const sample = this.road.sample(this.progress);
    this.position.copy(sample.position).setY(sample.position.y + 0.62);
    this.yaw = sample.heading;
    this.speed = 0;
    this.steering = 0;
    this.lateralDistance = 0;
    this.onRoad = true;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);
  }

  private buildModel(): void {
    const body = new Mesh(new BoxGeometry(2.05, 0.58, 4.15), bodyMaterial);
    body.position.y = 0.42;
    const nose = new Mesh(new BoxGeometry(1.86, 0.35, 1.08), bodyMaterial);
    nose.position.set(0, 0.69, -1.72);
    const cabin = new Mesh(new BoxGeometry(1.72, 0.78, 1.85), glassMaterial);
    cabin.position.set(0, 1.04, 0.08);
    cabin.scale.set(0.92, 1, 1);
    const roof = new Mesh(new BoxGeometry(1.58, 0.12, 1.55), bodyMaterial);
    roof.position.set(0, 1.49, 0.14);
    const bumper = new Mesh(new BoxGeometry(1.78, 0.18, 0.15), darkMaterial);
    bumper.position.set(0, 0.25, 2.11);
    const lampGeometry = new BoxGeometry(0.45, 0.16, 0.08);
    for (const x of [-0.64, 0.64]) {
      const lamp = new Mesh(lampGeometry, lightMaterial); lamp.position.set(x, 0.64, -2.11); this.group.add(lamp);
    }
    this.group.add(body, nose, cabin, roof, bumper);

    const wheelGeometry = new CylinderGeometry(0.38, 0.38, 0.26, 14);
    wheelGeometry.rotateZ(Math.PI / 2);
    for (const z of [-1.32, 1.34]) for (const x of [-1.08, 1.08]) {
      const pivot = new Group();
      pivot.position.set(x, 0.1, z);
      const wheel = new Mesh(wheelGeometry, darkMaterial);
      wheel.castShadow = true;
      pivot.add(wheel);
      this.group.add(pivot);
      this.wheels.push(wheel);
      if (z < 0) this.frontPivots.push(pivot);
    }
    this.group.traverse((object) => { if (object instanceof Mesh) object.castShadow = true; });
  }
}
