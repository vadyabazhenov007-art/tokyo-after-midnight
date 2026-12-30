import * as THREE from 'three';
import type { TextureLibrary } from './textures';
import type { CarLightUniform } from './asphalt';
import type { TrafficPhase } from '../types';
import { createVolumetricConeMaterial } from './weather';
import { createRng } from '../utils/rng';

export interface VehicleSystem {
  group: THREE.Group;
  flyingGroup: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    phase: TrafficPhase,
    dawnAmount: number,
    onCarPass?: (speedFactor: number, pan: number) => void
  ) => CarLightUniform[];
  dispose: () => void;
}

type VehicleKind = 'sedan' | 'taxi' | 'van';
type LaneAxis = 'ew+' | 'ew-' | 'ns+' | 'ns-';

interface VehicleInstance {
  mesh: THREE.Group;
  wheels: THREE.Object3D[];
  axis: LaneAxis;
  pos: number; // position along lane axis [-20..20]
  laneCoord: number; // perpendicular fixed coord
  speed: number;
  maxSpeed: number;
  length: number;
  passedCenter: boolean;
  headColor: THREE.Color;
  tailColor: THREE.Color;
  headCones: THREE.ShaderMaterial[];
  brakeMat: THREE.MeshStandardMaterial;
}

export function createVehicleSystem(textures: TextureLibrary): VehicleSystem {
  const group = new THREE.Group();
  group.name = 'TrafficVehicles';

  // Local clipping planes keep vehicles strictly inside the diorama plinth cut!
  const clipPlanes = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), 17.95),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), 17.95),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), 17.95),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), 17.95),
  ];

  const withClip = <T extends THREE.Material>(m: T): T => {
    m.clippingPlanes = clipPlanes;
    m.clipShadows = true;
    return m;
  };

  const tireMat = withClip(new THREE.MeshStandardMaterial({ color: '#14171f', roughness: 0.78, metalness: 0.1 }));
  const rimMat = withClip(new THREE.MeshStandardMaterial({ color: '#6a7588', roughness: 0.28, metalness: 0.9 }));
  const glassMat = withClip(new THREE.MeshPhysicalMaterial({
    color: '#0b1420',
    roughness: 0.08,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  }));
  const plateMat = withClip(new THREE.MeshBasicMaterial({ map: textures.carPlate }));
  const vanLogoMat = withClip(new THREE.MeshStandardMaterial({
    map: textures.vanLogo,
    roughness: 0.35,
    metalness: 0.3,
    emissive: new THREE.Color('#143448'),
    emissiveMap: textures.vanLogo,
    emissiveIntensity: 0.55,
  }));

  // Helper: Extruded sleek side profile centered at X=0, forward = +X
  const makeExtrudedCarBody = (pts: Array<[number, number]>, width: number, mat: THREE.Material) => {
    const shape = new THREE.Shape();
    pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.055,
      bevelSegments: 3,
      curveSegments: 8,
    });
    geo.translate(0, 0, -width * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const buildVehicle = (kind: VehicleKind, paintHex: string): {
    root: THREE.Group;
    wheels: THREE.Object3D[];
    length: number;
    headCones: THREE.ShaderMaterial[];
    brakeMat: THREE.MeshStandardMaterial;
  } => {
    const root = new THREE.Group();
    const wheels: THREE.Object3D[] = [];
    const headCones: THREE.ShaderMaterial[] = [];

    const bodyMat = withClip(new THREE.MeshPhysicalMaterial({
      color: paintHex,
      roughness: 0.2,
      metalness: 0.78,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }));
    const headMat = withClip(new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: new THREE.Color('#e2f6ff'), emissiveIntensity: 4.5,
    }));
    const brakeMat = withClip(new THREE.MeshStandardMaterial({
      color: '#2a060b', emissive: new THREE.Color('#ff1838'), emissiveIntensity: 3.8,
    }));

    let length = 4.35;
    let width = 1.68;
    let wheelX = [1.32, -1.32];
    let wheelZ = 0.88;
    let frontX = 2.2;
    let rearX = -2.18;

    if (kind === 'sedan' || kind === 'taxi') {
      const lowerPts: Array<[number, number]> = [
        [-2.08, 0.3],
        [-2.14, 0.62],
        [-2.02, 0.92],
        [-1.3, 0.96],
        [-0.95, 1.38],
        [0.45, 1.38],
        [1.12, 0.95],
        [2.02, 0.82],
        [2.16, 0.56],
        [2.06, 0.28],
      ];
      root.add(makeExtrudedCarBody(lowerPts, width, bodyMat));

      // Tinted cabin greenhouse slightly narrower & inset + dark B-pillar mullions
      const cabinPts: Array<[number, number]> = [
        [-1.22, 0.96],
        [-0.88, 1.33],
        [0.4, 1.33],
        [1.02, 0.95],
      ];
      const cabin = makeExtrudedCarBody(cabinPts, width - 0.12, glassMat);
      root.add(cabin);
      // B-pillars & roof cap panel for realistic automobile silhouette
      const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.05, width - 0.14), bodyMat);
      roofCap.position.set(-0.24, 1.38, 0);
      root.add(roofCap);
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.05), bodyMat);
        pillar.position.set(-0.26, 1.15, sz * (width * 0.5 - 0.01));
        root.add(pillar);
      }

      // Rear sporty spoiler on Cyber Sedan
      if (kind === 'sedan') {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, width - 0.14), bodyMat);
        wing.position.set(-1.95, 1.07, 0);
        wing.castShadow = true;
        root.add(wing);
        for (const wz of [-0.55, 0.55]) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.04), rimMat);
          strut.position.set(-1.95, 0.98, wz);
          root.add(strut);
        }
      }

      // Roof Taxi Lantern Beacon
      if (kind === 'taxi') {
        const beaconMat = withClip(new THREE.MeshStandardMaterial({
          color: '#ffd040', emissive: '#ffaa22', emissiveIntensity: 3.2,
        }));
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.56), beaconMat);
        lantern.position.set(0.0, 1.49, 0);
        root.add(lantern);

        // Two-tone yellow accent belt line
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.12, width + 0.16), withClip(new THREE.MeshStandardMaterial({
          color: '#ffb020', roughness: 0.35, metalness: 0.3,
        })));
        stripe.position.set(0, 0.68, 0);
        root.add(stripe);
      }
    } else {
      // Kei Cyber-Van / Delivery Truck
      length = 3.95;
      width = 1.62;
      wheelX = [1.18, -1.2];
      wheelZ = 0.85;
      frontX = 1.98;
      rearX = -1.98;
      const vanPts: Array<[number, number]> = [
        [-1.88, 0.32],
        [-1.92, 1.92],
        [-1.78, 2.08],
        [1.12, 2.08],
        [1.56, 1.65],
        [1.88, 1.05],
        [1.92, 0.36],
      ];
      root.add(makeExtrudedCarBody(vanPts, width, bodyMat));

      // Front windshield
      const ws = new THREE.Mesh(new THREE.PlaneGeometry(0.68, width - 0.16), glassMat);
      ws.position.set(1.62, 1.42, 0);
      ws.rotation.y = Math.PI / 2;
      ws.rotation.order = 'YXZ';
      ws.rotation.x = -0.62;
      root.add(ws);

      // Side glowing courier panels
      for (const side of [-1, 1]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.1), vanLogoMat);
        panel.position.set(-0.4, 1.32, side * (width * 0.5 + 0.08));
        if (side === -1) panel.rotation.y = Math.PI;
        root.add(panel);
      }
    }

    // Side wing mirrors
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.18), bodyMat);
      m.position.set(kind === 'van' ? 1.25 : 0.72, kind === 'van' ? 1.18 : 0.98, sz * (width * 0.5 + 0.14));
      root.add(m);
    }

    // Sculpted wheels with deep-dish metallic rims
    const wRadius = kind === 'van' ? 0.31 : 0.34;
    const tireGeo = new THREE.CylinderGeometry(wRadius, wRadius, 0.22, 18);
    tireGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(wRadius * 0.62, wRadius * 0.62, 0.24, 10);
    rimGeo.rotateX(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(wRadius * 1.1, 0.05, 0.25);

    for (const wx of wheelX) {
      for (const side of [-1, 1]) {
        const wp = new THREE.Group();
        wp.position.set(wx, wRadius, side * wheelZ);
        wp.add(new THREE.Mesh(tireGeo, tireMat));
        wp.add(new THREE.Mesh(rimGeo, rimMat));
        wp.add(new THREE.Mesh(spokeGeo, tireMat));
        const sp2 = new THREE.Mesh(spokeGeo, tireMat);
        sp2.rotation.z = Math.PI / 2;
        wp.add(sp2);
        root.add(wp);
        wheels.push(wp);
      }
    }

    // Continuous Cyberpunk LED Headlight bar + Rear Blade Taillight
    const headBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, width - 0.18), headMat);
    headBar.position.set(frontX, kind === 'van' ? 0.78 : 0.68, 0);
    root.add(headBar);

    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, width - 0.06), brakeMat);
    tailBar.position.set(rearX, kind === 'van' ? 0.78 : 0.78, 0);
    root.add(tailBar);

    // Japanese illuminated license plates
    const plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.19), plateMat);
    plateR.position.set(rearX - 0.03, 0.5, 0);
    plateR.rotation.y = -Math.PI / 2;
    const plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.18), plateMat);
    plateF.position.set(frontX + 0.03, 0.44, 0);
    plateF.rotation.y = Math.PI / 2;
    root.add(plateR, plateF);

    // Volumetric headlight projection cones (balanced so crosswalk never blows out white!)
    for (const hz of [-0.55, 0.55]) {
      const cMat = withClip(createVolumetricConeMaterial('#d6ecff', 0.055));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.75, 4.4, 14, 1, true), cMat);
      cone.rotation.z = Math.PI / 2;
      cone.position.set(frontX + 2.25, 0.58, hz);
      root.add(cone);
      headCones.push(cMat);
    }

    return { root, wheels, length, headCones, brakeMat };
  };

  // Authentic Japan LEFT-HAND traffic lanes!
  // +X (Eastbound) => left side z = 4.0
  // -X (Westbound) => left side z = 9.0
  // +Z (Southbound) => left side x = 8.2
  // -Z (Northbound) => left side x = 3.8
  const specs: Array<{ kind: VehicleKind; color: string; axis: LaneAxis; lane: number; start: number; speed: number }> = [
    { kind: 'sedan', color: '#1a2030', axis: 'ew+', lane: 4.0, start: -9.5, speed: 6.2 },
    { kind: 'taxi', color: '#181a22', axis: 'ew+', lane: 4.0, start: 10.5, speed: 5.8 },
    { kind: 'sedan', color: '#8a98b0', axis: 'ew-', lane: 9.0, start: 7.2, speed: 6.6 },
    { kind: 'van', color: '#1f2838', axis: 'ew-', lane: 9.0, start: -12.5, speed: 5.2 },
    { kind: 'taxi', color: '#191b22', axis: 'ns+', lane: 8.2, start: -11.0, speed: 5.6 },
    { kind: 'sedan', color: '#421628', axis: 'ns-', lane: 3.8, start: 14.5, speed: 6.1 },
  ];

  const vehicles: VehicleInstance[] = specs.map((sp) => {
    const built = buildVehicle(sp.kind, sp.color);
    const v: VehicleInstance = {
      mesh: built.root,
      wheels: built.wheels,
      axis: sp.axis,
      pos: sp.start,
      laneCoord: sp.lane,
      speed: sp.speed,
      maxSpeed: sp.speed,
      length: built.length,
      passedCenter: false,
      headColor: new THREE.Color('#ccecff'),
      tailColor: new THREE.Color('#ff1c3f'),
      headCones: built.headCones,
      brakeMat: built.brakeMat,
    };

    if (sp.axis === 'ew+') {
      v.mesh.position.set(sp.start, 0, sp.lane);
      v.mesh.rotation.y = 0;
    } else if (sp.axis === 'ew-') {
      v.mesh.position.set(sp.start, 0, sp.lane);
      v.mesh.rotation.y = Math.PI;
    } else if (sp.axis === 'ns+') {
      v.mesh.position.set(sp.lane, 0, sp.start);
      v.mesh.rotation.y = -Math.PI / 2;
    } else {
      v.mesh.position.set(sp.lane, 0, sp.start);
      v.mesh.rotation.y = Math.PI / 2;
    }

    group.add(v.mesh);
    return v;
  });

  // Distant high-altitude flying AV / Spinner light streaks in the fogged upper city
  const flyingGroup = new THREE.Group();
  flyingGroup.name = 'FlyingAVTrails';
  const rng = createRng(991);
  interface Flyer {
    mesh: THREE.Group;
    angle: number;
    radius: number;
    height: number;
    speed: number;
    dir: number;
  }
  const flyers: Flyer[] = [];
  for (let i = 0; i < 8; i++) {
    const fg = new THREE.Group();
    const isCyan = i % 2 === 0;
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.25, 0.45),
      new THREE.MeshBasicMaterial({ color: isCyan ? '#9ef5ff' : '#ff98b8' })
    );
    const trail = new THREE.Mesh(
      new THREE.PlaneGeometry(5.5, 0.16),
      new THREE.MeshBasicMaterial({
        color: isCyan ? '#2cf2ff' : '#ff2e88',
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    trail.position.x = -3.0;
    fg.add(head, trail);
    flyingGroup.add(fg);
    flyers.push({
      mesh: fg,
      angle: rng() * Math.PI * 2,
      radius: 44 + rng() * 20,
      height: 28 + rng() * 14,
      speed: 0.10 + rng() * 0.12,
      dir: i % 3 === 0 ? -1 : 1,
    });
  }

  const carLights: CarLightUniform[] = [];

  const update = (
    dt: number,
    _elapsed: number,
    phase: TrafficPhase,
    dawnAmount: number,
    onCarPass?: (speedFactor: number, pan: number) => void
  ): CarLightUniform[] => {
    carLights.length = 0;

    for (const v of vehicles) {
      const dir = v.axis === 'ew+' || v.axis === 'ns+' ? 1 : -1;
      const isEW = v.axis === 'ew+' || v.axis === 'ew-';
      const sig = isEW ? phase.ewState : phase.nsState;

      // Stop bar positions along lane axis
      let stopAt = 999;
      if (v.axis === 'ew+') stopAt = -2.2 - v.length * 0.55;
      if (v.axis === 'ew-') stopAt = 14.2 + v.length * 0.55;
      if (v.axis === 'ns+') stopAt = -2.0 - v.length * 0.55;
      if (v.axis === 'ns-') stopAt = 14.9 + v.length * 0.55;

      const distToStop = (stopAt - v.pos) * dir;
      let shouldStop = sig !== 'green' && distToStop > -0.3 && distToStop < 3.6;

      // Check spacing against vehicle ahead in same lane
      for (const other of vehicles) {
        if (other === v || other.axis !== v.axis) continue;
        const aheadDist = (other.pos - v.pos) * dir;
        if (aheadDist > 0 && aheadDist < (v.length + other.length) * 0.5 + 2.4) {
          shouldStop = true;
        }
      }

      const targetSpeed = shouldStop ? 0 : v.maxSpeed;
      v.speed += (targetSpeed - v.speed) * Math.min(1, dt * (shouldStop ? 5.2 : 2.8));
      v.pos += dir * v.speed * dt;

      // Wrap seamlessly beyond clipping boundary
      if (dir > 0 && v.pos > 21.5) {
        v.pos = -21.5;
        v.passedCenter = false;
      } else if (dir < 0 && v.pos < -21.5) {
        v.pos = 21.5;
        v.passedCenter = false;
      }

      if (isEW) {
        v.mesh.position.set(v.pos, 0, v.laneCoord);
      } else {
        v.mesh.position.set(v.laneCoord, 0, v.pos);
      }

      // Spin wheels according to velocity
      for (const w of v.wheels) {
        w.rotation.z -= (v.speed / 0.34) * dt;
      }

      // Brake lights brighten when slowing/stopped
      v.brakeMat.emissiveIntensity = shouldStop ? 6.2 : 3.2;

      // Soften headlight cones slightly at dawn
      for (const cm of v.headCones) {
        cm.uniforms.uOpacity.value = 0.055 * (1 - dawnAmount * 0.55);
      }

      // Trigger subtle passing car audio whoosh
      if (!v.passedCenter && Math.abs(v.pos - 6.0) < 1.2 && v.speed > 2.5) {
        v.passedCenter = true;
        onCarPass?.(0.85 + v.speed * 0.05, Math.max(-0.8, Math.min(0.8, (v.laneCoord - 6.0) * 0.12)));
      }

      // Dynamic wet asphalt ground light uniforms (calibrated so reflections stay crisp without whiteout!)
      const edgeFade = Math.max(0, Math.min(1, (18.2 - Math.abs(v.pos)) / 2.2));
      const fx = isEW ? dir : 0;
      const fz = isEW ? 0 : dir;
      const cx = v.mesh.position.x;
      const cz = v.mesh.position.z;

      if (carLights.length < 8 && edgeFade > 0.05) {
        carLights.push({
          pos: new THREE.Vector3(cx + fx * (v.length * 0.58), cz + fz * (v.length * 0.58), 5.4),
          dir: new THREE.Vector3(fx, fz, 0.42 * edgeFade * (1 - dawnAmount * 0.45)),
          color: v.headColor,
        });
      }
      if (carLights.length < 8 && edgeFade > 0.05 && shouldStop) {
        carLights.push({
          pos: new THREE.Vector3(cx - fx * (v.length * 0.52), cz - fz * (v.length * 0.52), 3.4),
          dir: new THREE.Vector3(-fx, -fz, 0.48 * edgeFade),
          color: v.tailColor,
        });
      }
    }

    // Update distant flying AV trails
    for (const f of flyers) {
      f.angle += f.speed * f.dir * dt;
      const x = Math.cos(f.angle) * f.radius;
      const z = Math.sin(f.angle) * f.radius;
      f.mesh.position.set(x, f.height, z);
      f.mesh.rotation.y = -f.angle + (f.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    }

    return carLights;
  };

  return {
    group,
    flyingGroup,
    update,
    dispose: () => {
      // Geometry/material cleanup handled via scene traversal in createScene
    },
  };
}
