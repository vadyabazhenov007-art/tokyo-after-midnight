import * as THREE from 'three';
import type { TextureLibrary } from './textures';
import type { SignRig } from '../types';
import { createRng } from '../utils/rng';
import { createVolumetricConeMaterial } from './weather';

export interface CityBuildResult {
  group: THREE.Group;
  holoMaterials: THREE.ShaderMaterial[];
  skylineGroup: THREE.Group;
  dispose: () => void;
}

function makeTiledPBR(
  set: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; emissiveMap?: THREE.CanvasTexture },
  rx: number,
  ry: number,
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  const cloneTex = (t: THREE.CanvasTexture) => {
    const c = t.clone();
    c.needsUpdate = true;
    c.wrapS = THREE.RepeatWrapping;
    c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(rx, ry);
    return c;
  };
  return new THREE.MeshStandardMaterial({
    map: cloneTex(set.map),
    normalMap: cloneTex(set.normalMap),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: cloneTex(set.roughnessMap),
    emissiveMap: set.emissiveMap ? cloneTex(set.emissiveMap) : undefined,
    roughness: 0.72,
    metalness: 0.12,
    ...extra,
  });
}

export function buildCity(textures: TextureLibrary, rig: SignRig): CityBuildResult {
  const group = new THREE.Group();
  group.name = 'CityArchitecture';
  const holoMaterials: THREE.ShaderMaterial[] = [];
  const rng = createRng(404);

  const darkSteelMat = new THREE.MeshStandardMaterial({ color: '#1b212c', roughness: 0.36, metalness: 0.84 });
  const brushedSteelMat = new THREE.MeshStandardMaterial({ color: '#4d586a', roughness: 0.28, metalness: 0.88 });
  const rustyPipeMat = new THREE.MeshStandardMaterial({ color: '#4e3c35', roughness: 0.62, metalness: 0.62 });
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#12161f', roughness: 0.48, metalness: 0.55 });
  const whiteRailingMat = new THREE.MeshStandardMaterial({ color: '#b6c0ce', roughness: 0.38, metalness: 0.45 });
  const warmWoodMat = new THREE.MeshStandardMaterial({ color: '#4e3222', roughness: 0.66, metalness: 0.08 });
  const cableMat = new THREE.MeshStandardMaterial({ color: '#0d1016', roughness: 0.6, metalness: 0.4 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#102234',
    roughness: 0.06,
    metalness: 0.24,
    transparent: true,
    opacity: 0.28,
    envMapIntensity: 1.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    depthWrite: false,
  });

  const makeNeonSignMat = (
    tex: THREE.CanvasTexture,
    intensity: number,
    groupType: 'neon' | 'interior' | 'lantern' | 'accent' = 'neon',
    flicker?: { speed: number; phase: number; strength: number; broken?: boolean }
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: tex,
      emissiveIntensity: intensity,
      roughness: 0.25,
      metalness: 0.1,
    });
    rig.neonMaterials.push({ material: mat, baseIntensity: intensity, group: groupType, flicker });
    return mat;
  };

  // Helper: Mounted Sign Box with dark steel frame + mounting brackets
  const addBladeSign = (
    parent: THREE.Object3D,
    tex: THREE.CanvasTexture,
    w: number,
    h: number,
    depth: number,
    pos: [number, number, number],
    rotY: number,
    intensity = 2.0,
    bracketSide: 'left' | 'right' | 'back' | 'none' = 'left',
    flicker?: { speed: number; phase: number; strength: number; broken?: boolean }
  ) => {
    const sGroup = new THREE.Group();
    sGroup.position.set(pos[0], pos[1], pos[2]);
    sGroup.rotation.y = rotY;

    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.16, depth + 0.08), darkSteelMat);
    frame.castShadow = true;
    sGroup.add(frame);

    const faceMat = makeNeonSignMat(tex, intensity, 'neon', flicker);
    const faceGeo = new THREE.PlaneGeometry(w, h);
    const f1 = new THREE.Mesh(faceGeo, faceMat);
    f1.position.z = depth * 0.5 + 0.045;
    const f2 = new THREE.Mesh(faceGeo, faceMat);
    f2.position.z = -(depth * 0.5 + 0.045);
    f2.rotation.y = Math.PI;
    sGroup.add(f1, f2);

    // Structural truss mounting struts
    if (bracketSide === 'left' || bracketSide === 'right') {
      const dir = bracketSide === 'left' ? -1 : 1;
      for (const by of [-h * 0.34, h * 0.34]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.09), brushedSteelMat);
        strut.position.set(dir * (w * 0.5 + 0.36), by, 0);
        sGroup.add(strut);
      }
      // Diagonal brace
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.055, 0.055), brushedSteelMat);
      brace.position.set(dir * (w * 0.5 + 0.3), -h * 0.44, 0);
      brace.rotation.z = dir * 0.52;
      sGroup.add(brace);
    } else if (bracketSide === 'back') {
      for (const bx of [-w * 0.36, w * 0.36]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.46), brushedSteelMat);
        strut.position.set(bx, 0, -0.25);
        sGroup.add(strut);
      }
    }

    parent.add(sGroup);
    return sGroup;
  };

  // Helper: Outdoor Japanese AC condenser unit with grille & animated spinning fan!
  const addACUnit = (parent: THREE.Object3D, pos: [number, number, number], rotY: number) => {
    const u = new THREE.Group();
    u.position.set(pos[0], pos[1], pos[2]);
    u.rotation.y = rotY;

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.62, 0.38), new THREE.MeshStandardMaterial({
      color: '#5a6270', roughness: 0.58, metalness: 0.45,
    }));
    body.castShadow = true;
    u.add(body);

    const grilleRing = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.024, 8, 20), darkSteelMat);
    grilleRing.position.set(-0.14, 0.0, 0.195);
    u.add(grilleRing);

    const cavity = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), new THREE.MeshBasicMaterial({ color: '#0b0e14' }));
    cavity.position.set(-0.14, 0.0, 0.191);
    u.add(cavity);

    const fanPivot = new THREE.Group();
    fanPivot.position.set(-0.14, 0.0, 0.194);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.055, 0.012), brushedSteelMat);
      blade.rotation.z = (i * Math.PI) / 2;
      fanPivot.add(blade);
    }
    u.add(fanPivot);
    rig.spinners.push(fanPivot);

    // Side copper/insulated hose
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.5, 8), rustyPipeMat);
    pipe.position.set(0.45, -0.06, 0.0);
    u.add(pipe);

    // Mounting wall brackets
    for (const bx of [-0.3, 0.3]) {
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.42), darkSteelMat);
      br.position.set(bx, -0.33, -0.02);
      u.add(br);
    }

    parent.add(u);
  };

  // Helper: Vertical pipe bundle along a facade
  const addPipeRun = (parent: THREE.Object3D, x: number, z: number, h: number, radius = 0.075, count = 2, spreadAxis: 'x' | 'z' = 'x') => {
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) * 0.5) * radius * 2.5;
      const p = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * (i === 0 ? 1 : 0.72), radius * (i === 0 ? 1 : 0.72), h, 10),
        i === 1 ? rustyPipeMat : brushedSteelMat
      );
      p.position.set(x + (spreadAxis === 'x' ? offset : 0), h * 0.5 + 0.18, z + (spreadAxis === 'z' ? offset : 0));
      p.castShadow = true;
      parent.add(p);

      // Periodic wall clamp rings
      for (let cy = 2.0; cy < h; cy += 3.2) {
        const clamp = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.15, 0.018, 6, 12), darkSteelMat);
        clamp.rotation.x = Math.PI / 2;
        clamp.position.set(p.position.x, cy, p.position.z);
        parent.add(clamp);
      }
    }
  };

  // Helper: Steel Fire-Escape Balcony with slatted grate floor & handrail
  const addBalcony = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, d: number, rotY = 0) => {
    const b = new THREE.Group();
    b.position.set(x, y, z);
    b.rotation.y = rotY;

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), darkSteelMat);
    floor.castShadow = true;
    floor.receiveShadow = true;
    b.add(floor);

    // Front rail + corner posts
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.045, 0.045), brushedSteelMat);
    topRail.position.set(0, 0.96, d * 0.5 - 0.04);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, 0.03), brushedSteelMat);
    midRail.position.set(0, 0.52, d * 0.5 - 0.04);
    b.add(topRail, midRail);

    const posts = Math.max(3, Math.round(w / 1.1) + 1);
    for (let i = 0; i < posts; i++) {
      const px = -w * 0.5 + (i / (posts - 1)) * w;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.96, 0.04), darkSteelMat);
      post.position.set(px, 0.48, d * 0.5 - 0.04);
      b.add(post);
    }
    for (const sx of [-w * 0.5 + 0.02, w * 0.5 - 0.02]) {
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, d), brushedSteelMat);
      sideRail.position.set(sx, 0.96, 0);
      b.add(sideRail);
    }

    parent.add(b);
  };

  // Helper: Rooftop Japanese elevated stainless steel water tank
  const addWaterTank = (parent: THREE.Object3D, x: number, baseY: number, z: number) => {
    const t = new THREE.Group();
    t.position.set(x, baseY, z);
    const legGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.05, 8);
    for (const [lx, lz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) {
      const leg = new THREE.Mesh(legGeo, darkSteelMat);
      leg.position.set(lx, 0.52, lz);
      t.add(leg);
    }
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 1.75, 20), brushedSteelMat);
    tank.position.y = 1.92;
    tank.castShadow = true;
    t.add(tank);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.92, 0.34, 20), darkSteelMat);
    cap.position.y = 2.96;
    t.add(cap);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.03, 6, 22), darkSteelMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 1.9;
    t.add(band);
    parent.add(t);
  };

  // Helper: Antenna mast + blinking red aviation beacon
  const addAntenna = (parent: THREE.Object3D, x: number, baseY: number, z: number, height: number) => {
    const a = new THREE.Group();
    a.position.set(x, baseY, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.11, height, 8), brushedSteelMat);
    pole.position.y = height * 0.5;
    a.add(pole);

    for (let cy = 1.2; cy < height - 0.6; cy += 1.4) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.85 - (cy / height) * 0.5, 0.04, 0.04), darkSteelMat);
      cross.position.y = cy;
      a.add(cross);
    }

    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2244').multiplyScalar(4.2) });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), beaconMat);
    bulb.position.y = height + 0.08;
    a.add(bulb);
    rig.blinkers.push({ material: beaconMat, phase: rng() * 6.28, speed: 2.1, base: 4.2 });
    parent.add(a);
  };

  // Helper: Japanese glowing paper chochin lantern
  const addLantern = (parent: THREE.Object3D, pos: [number, number, number], texIdx: number, scale = 1.0) => {
    const l = new THREE.Group();
    l.position.set(pos[0], pos[1], pos[2]);

    const bodyGeo = new THREE.SphereGeometry(0.18 * scale, 14, 12);
    bodyGeo.scale(1.0, 1.48, 1.0);
    const lMat = new THREE.MeshStandardMaterial({
      map: textures.lanterns[texIdx % textures.lanterns.length],
      emissive: new THREE.Color('#ff6a3c'),
      emissiveMap: textures.lanterns[texIdx % textures.lanterns.length],
      emissiveIntensity: 2.4,
      roughness: 0.55,
    });
    rig.neonMaterials.push({
      material: lMat,
      baseIntensity: 2.4,
      group: 'lantern',
      flicker: { speed: 2.2 + rng(), phase: rng() * 6.28, strength: 0.08 },
    });

    const body = new THREE.Mesh(bodyGeo, lMat);
    l.add(body);
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * scale, 0.1 * scale, 0.06 * scale, 12), darkTrimMat);
    capTop.position.y = 0.27 * scale;
    const capBot = capTop.clone();
    capBot.position.y = -0.27 * scale;
    l.add(capTop, capBot);

    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6), cableMat);
    wire.position.y = 0.39 * scale;
    l.add(wire);

    parent.add(l);
  };

  // Helper: Glowing Japanese Vending Machine
  const addVendingMachine = (parent: THREE.Object3D, pos: [number, number, number], rotY: number, theme: 'blue' | 'red') => {
    const vm = new THREE.Group();
    vm.position.set(pos[0], pos[1], pos[2]);
    vm.rotation.y = rotY;

    const shellMat = new THREE.MeshStandardMaterial({
      color: theme === 'blue' ? '#162c4d' : '#4a1520',
      roughness: 0.34,
      metalness: 0.55,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.88, 0.72), shellMat);
    body.position.y = 0.94;
    body.castShadow = true;
    body.receiveShadow = true;
    vm.add(body);

    const tex = theme === 'blue' ? textures.vendingFrontBlue : textures.vendingFrontRed;
    const frontMat = makeNeonSignMat(tex, 1.75, 'interior');
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 1.78), frontMat);
    front.position.set(0, 0.95, 0.365);
    vm.add(front);

    // Side glowing accent stripe
    const stripMat = new THREE.MeshStandardMaterial({
      color: '#101824',
      emissive: new THREE.Color(theme === 'blue' ? '#2cf2ff' : '#ff477e'),
      emissiveIntensity: 1.6,
    });
    rig.neonMaterials.push({ material: stripMat, baseIntensity: 1.6, group: 'neon' });
    for (const sx of [-0.49, 0.49]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.68, 0.05), stripMat);
      s.position.set(sx, 0.96, 0.36);
      vm.add(s);
    }

    parent.add(vm);
  };

  // Helper: Catenary drooping power cable
  const addCable = (parent: THREE.Object3D, a: [number, number, number], b: [number, number, number], sag = 0.65, radius = 0.02) => {
    const p0 = new THREE.Vector3(...a);
    const p2 = new THREE.Vector3(...b);
    const mid = p0.clone().lerp(p2, 0.5);
    mid.y -= sag;
    const curve = new THREE.CatmullRomCurve3([p0, mid, p2]);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, radius, 6, false), cableMat);
    parent.add(mesh);
  };

  // =========================================================================
  // 1. NW CORNER HERO BUILDING — "ネオ街 2077 / 黒猫ラーメン"
  // Footprint: x in [-6.5, 0.6], z in [-6.5, 0.6], height 17.6m
  // =========================================================================
  const hero = new THREE.Group();
  hero.name = 'HeroCornerBuilding';
  const heroW = 7.1;
  const heroD = 7.1;
  const heroH = 17.6;
  const hcx = -2.95;
  const hcz = -2.95;

  const heroTileMat = makeTiledPBR(textures.tileDark, 2.5, 5.2, { metalness: 0.22, roughness: 0.58 });
  const heroWinMat = makeTiledPBR(textures.windowResidential, 2.0, 4.0, {
    emissive: new THREE.Color('#ffdcb0'),
    emissiveIntensity: 1.05,
    metalness: 0.35,
    roughness: 0.32,
  });
  rig.neonMaterials.push({ material: heroWinMat, baseIntensity: 1.05, group: 'interior' });

  // Main upper tower body (above ground floor ramen shop)
  const heroUpper = new THREE.Mesh(new THREE.BoxGeometry(heroW, heroH - 3.6, heroD), heroTileMat);
  heroUpper.position.set(hcx, 3.6 + (heroH - 3.6) * 0.5, hcz);
  heroUpper.castShadow = true;
  heroUpper.receiveShadow = true;
  hero.add(heroUpper);

  // Recessed glowing window curtain panels on all 4 upper facades
  const addWindowPanel = (parent: THREE.Object3D, w: number, h: number, pos: [number, number, number], rotY: number, mat: THREE.Material) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    p.position.set(pos[0], pos[1], pos[2]);
    p.rotation.y = rotY;
    parent.add(p);
  };
  addWindowPanel(hero, 5.6, 12.2, [hcx, 10.6, 0.62], 0, heroWinMat);
  addWindowPanel(hero, 5.6, 12.2, [0.62, 10.6, hcz], Math.PI / 2, heroWinMat);
  addWindowPanel(hero, 5.6, 12.2, [hcx, 10.6, -6.52], Math.PI, heroWinMat);
  addWindowPanel(hero, 5.6, 12.2, [-6.52, 10.6, hcz], -Math.PI / 2, heroWinMat);

  // Ground floor core (slightly recessed under upper overhang for dramatic arcade depth!)
  const heroBaseMat = makeTiledPBR(textures.concreteDark, 2.0, 1.2, { color: '#6b707e' });
  const heroBase = new THREE.Mesh(new THREE.BoxGeometry(heroW - 0.5, 3.62, heroD - 0.5), heroBaseMat);
  heroBase.position.set(hcx, 1.97, hcz);
  heroBase.castShadow = true;
  heroBase.receiveShadow = true;
  hero.add(heroBase);

  // Extruded architectural corner pillars
  for (const [px, pz] of [[-6.35, 0.45], [0.45, 0.45], [0.45, -6.35], [-6.35, -6.35]]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.54, heroH + 0.1, 0.54), darkTrimMat);
    pil.position.set(px, heroH * 0.5 + 0.16, pz);
    pil.castShadow = true;
    hero.add(pil);
  }

  // Horizontal concrete cornice floor bands
  for (const fy of [3.65, 7.2, 10.8, 14.3, 17.65]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(heroW + 0.34, 0.28, heroD + 0.34), darkTrimMat);
    band.position.set(hcx, fy, hcz);
    band.castShadow = true;
    hero.add(band);
  }

  // Glowing cyan cyberpunk crown strip around roofline
  const crownMat = new THREE.MeshStandardMaterial({
    color: '#0e2836', emissive: new THREE.Color('#2cf2ff'), emissiveIntensity: 2.3,
  });
  rig.neonMaterials.push({ material: crownMat, baseIntensity: 2.3, group: 'neon' });
  const crown = new THREE.Mesh(new THREE.BoxGeometry(heroW + 0.42, 0.12, heroD + 0.42), crownMat);
  crown.position.set(hcx, 17.85, hcz);
  hero.add(crown);

  // Rooftop parapet wall
  const pThick = 0.32;
  const pH = 0.95;
  const pN = new THREE.Mesh(new THREE.BoxGeometry(heroW + 0.1, pH, pThick), heroBaseMat);
  pN.position.set(hcx, heroH + 0.45, -6.45);
  const pS = pN.clone(); pS.position.z = 0.55;
  const pE = new THREE.Mesh(new THREE.BoxGeometry(pThick, pH, heroD + 0.1), heroBaseMat);
  pE.position.set(0.55, heroH + 0.45, hcz);
  const pW = pE.clone(); pW.position.x = -6.45;
  hero.add(pN, pS, pE, pW);

  // Ground-floor Recessed Ramen Shop ("黒猫ラーメン") facing South (+Z) & wrapping corner
  const ramenIntMat = new THREE.MeshStandardMaterial({
    map: textures.ramenInterior,
    emissive: new THREE.Color('#ffaa55'),
    emissiveMap: textures.ramenInterior,
    emissiveIntensity: 1.4,
    roughness: 0.55,
  });
  rig.neonMaterials.push({ material: ramenIntMat, baseIntensity: 1.4, group: 'interior' });
  const ramenBackS = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.55), ramenIntMat);
  ramenBackS.position.set(-2.9, 1.46, 0.365);
  hero.add(ramenBackS);

  // Wooden sliding door frame mullions
  for (const mx of [-5.65, -4.2, -1.6, -0.15]) {
    const mull = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.56, 0.12), warmWoodMat);
    mull.position.set(mx, 1.46, 0.56);
    hero.add(mull);
  }
  const topTrack = new THREE.Mesh(new THREE.BoxGeometry(5.66, 0.12, 0.14), warmWoodMat);
  topTrack.position.set(-2.9, 2.74, 0.56);
  hero.add(topTrack);

  // Wooden ramen counter & 4 detailed steel-legged stools inside shop edge
  const counter = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.12, 0.46), warmWoodMat);
  counter.position.set(-2.9, 0.98, 0.52);
  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.78, 0.36), darkTrimMat);
  counterBase.position.set(-2.9, 0.56, 0.46);
  hero.add(counter, counterBase);
  for (let i = 0; i < 4; i++) {
    const sx = -4.55 + i * 1.1;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 14), new THREE.MeshStandardMaterial({ color: '#7a2626', roughness: 0.6 }));
    seat.position.set(sx, 0.74, 0.78);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.54, 8), brushedSteelMat);
    stem.position.set(sx, 0.45, 0.78);
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.03, 12), darkSteelMat);
    baseRing.position.set(sx, 0.2, 0.78);
    hero.add(seat, stem, baseRing);
  }

  // Noren cloth curtain mounted cleanly forward of doors so lanterns hang in front without clipping
  const norenMat = new THREE.MeshStandardMaterial({
    map: textures.noren, roughness: 0.88, side: THREE.DoubleSide,
  });
  const norenBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 3.65, 8), warmWoodMat);
  norenBar.rotation.z = Math.PI / 2;
  norenBar.position.set(-2.85, 2.7, 0.9);
  const noren = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.88), norenMat);
  noren.position.set(-2.85, 2.26, 0.9);
  hero.add(norenBar, noren);

  // Sliding glass shopfront doors wrapping east corner
  const glassS = new THREE.Mesh(new THREE.PlaneGeometry(5.55, 2.52), glassMat);
  glassS.position.set(-2.9, 1.46, 0.58);
  const glassE = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 2.52), glassMat);
  glassE.position.set(0.42, 1.46, -2.5);
  glassE.rotation.y = Math.PI / 2;
  const eastGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.7, 2.45), ramenIntMat);
  eastGlow.position.set(0.365, 1.46, -2.5);
  eastGlow.rotation.y = Math.PI / 2;
  hero.add(glassS, glassE, eastGlow);
  for (const ez of [-4.8, -2.5, -0.2]) {
    const mullE = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.56, 0.11), warmWoodMat);
    mullE.position.set(0.42, 1.46, ez);
    hero.add(mullE);
  }

  // Corrugated dripping awning wrapping South + East
  const awningMat = makeTiledPBR(textures.corrugatedMetal, 4.0, 1.0, {
    color: '#6b222c', metalness: 0.55, roughness: 0.42,
  });
  const awnS = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.1, 1.15), awningMat);
  awnS.position.set(-2.8, 3.05, 1.08);
  awnS.rotation.x = 0.24;
  awnS.castShadow = true;
  const awnE = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 6.2), awningMat);
  awnE.position.set(1.08, 3.05, -2.8);
  awnE.rotation.z = -0.24;
  awnE.castShadow = true;
  hero.add(awnS, awnE);

  // Hanging chochin paper lanterns cleanly in front of noren & awning edge (zero clipping!)
  addLantern(hero, [-5.15, 2.34, 1.38], 0, 0.96);
  addLantern(hero, [-0.62, 2.34, 1.38], 1, 0.94);
  addLantern(hero, [1.38, 2.34, -0.9], 2, 0.96);
  addLantern(hero, [1.38, 2.34, -2.55], 0, 0.94);
  addLantern(hero, [1.38, 2.34, -4.2], 1, 0.96);

  // Horizontal ramen main fascia sign + corner menu board
  addBladeSign(hero, textures.signs.h_ramen_main, 5.4, 1.25, 0.28, [-2.85, 3.92, 0.98], 0, 2.4, 'back');
  // Standing illuminated menu easel on NW sidewalk
  const easel = new THREE.Group();
  easel.position.set(-0.25, 0.18, 1.12);
  easel.rotation.y = 0.35;
  const eFrame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.12, 0.08), darkTrimMat);
  eFrame.position.y = 0.62;
  const eFace = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.96), makeNeonSignMat(textures.ramenMenu, 1.4, 'interior'));
  eFace.position.set(0, 0.62, 0.046);
  const eLegs = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.32), darkSteelMat);
  eLegs.position.y = 0.11;
  easel.add(eFrame, eFace, eLegs);
  hero.add(easel);

  // Ramen exhaust vent + steam plume
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.55, 0.55), brushedSteelMat);
  hood.position.set(0.85, 3.65, -4.8);
  hero.add(hood);
  rig.steamAnchors.push({
    position: new THREE.Vector3(1.12, 3.7, -4.8),
    scale: 1.0,
    tint: new THREE.Color('#ffbe88'),
    speed: 0.95,
  });

  // Hero protruding vertical neon blade signs!
  addBladeSign(hero, textures.signs.v_neogai, 1.45, 5.9, 0.36, [1.9, 12.2, 0.35], Math.PI * 0.25, 2.6, 'left');
  addBladeSign(hero, textures.signs.v_ramen, 1.25, 4.6, 0.32, [1.65, 7.6, -2.5], Math.PI / 2, 2.5, 'left');
  addBladeSign(hero, textures.signs.v_bar, 1.2, 4.4, 0.32, [-0.6, 8.6, 1.65], 0, 2.55, 'right', {
    speed: 17, phase: 1.2, strength: 0.26, broken: true,
  });
  addBladeSign(hero, textures.signs.v_arcade, 1.25, 4.9, 0.32, [-4.8, 12.8, 1.65], 0, 2.4, 'right');

  // Fire escape balconies, AC units, and pipe runs
  addBalcony(hero, -2.9, 7.28, 1.08, 4.6, 0.9, 0);
  addBalcony(hero, -2.9, 10.88, 1.08, 4.6, 0.9, 0);
  addBalcony(hero, 1.08, 10.88, -2.9, 4.6, 0.9, Math.PI / 2);
  addBalcony(hero, -2.9, 7.28, -6.98, 4.4, 0.9, Math.PI);

  addACUnit(hero, [-1.2, 4.7, 0.8], 0);
  addACUnit(hero, [-4.6, 5.2, 0.8], 0);
  addACUnit(hero, [-4.8, 8.6, 0.8], 0);
  addACUnit(hero, [0.82, 5.4, -4.6], Math.PI / 2);
  addACUnit(hero, [0.82, 8.9, -1.4], Math.PI / 2);
  addACUnit(hero, [-2.1, 8.4, -6.72], Math.PI);
  addACUnit(hero, [-4.2, 12.2, -6.72], Math.PI);

  addPipeRun(hero, 0.68, -0.35, 17.5, 0.08, 2, 'z');
  addPipeRun(hero, -5.95, 0.68, 17.5, 0.075, 2, 'x');
  addPipeRun(hero, -6.68, -3.5, 17.0, 0.09, 3, 'z');

  // Rooftop props
  addWaterTank(hero, -4.8, heroH, -4.9);
  addAntenna(hero, -1.1, heroH, -1.1, 5.4);
  const roofShed = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 2.6), heroBaseMat);
  roofShed.position.set(-1.6, heroH + 1.1, -4.6);
  roofShed.castShadow = true;
  hero.add(roofShed);
  const roofAC1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.0), brushedSteelMat);
  roofAC1.position.set(-4.5, heroH + 0.5, -1.5);
  hero.add(roofAC1);

  // Subtle Hero warm & cyan/magenta bounce lights (short range, decay 2, zero washout)
  const ramenLight = new THREE.PointLight('#ff9a44', 11, 9.5, 2.0);
  ramenLight.position.set(-2.5, 2.4, 1.9);
  hero.add(ramenLight);
  rig.neonLights.push({ light: ramenLight, baseIntensity: 11, group: 'interior' });

  const cornerCyanLight = new THREE.PointLight('#2cf2ff', 14, 12, 1.85);
  cornerCyanLight.position.set(2.4, 10.5, 1.8);
  hero.add(cornerCyanLight);
  rig.neonLights.push({ light: cornerCyanLight, baseIntensity: 14, group: 'neon' });

  const cornerMagLight = new THREE.PointLight('#ff2e88', 11, 11, 1.9);
  cornerMagLight.position.set(-1.2, 8.2, 2.4);
  hero.add(cornerMagLight);
  rig.neonLights.push({
    light: cornerMagLight,
    baseIntensity: 11,
    group: 'neon',
    flicker: { speed: 17, phase: 1.2, strength: 0.22 },
  });

  group.add(hero);

  // =========================================================================
  // 2. MID-LEFT BRUTALIST CYBER TOWER — "新宿サイバー"
  // Footprint: x in [-16.6, -8.8], z in [-6.8, 0.8], height 22.0m
  // =========================================================================
  const tower = new THREE.Group();
  tower.name = 'ShinjukuCyberTower';
  const tw = 7.8;
  const td = 7.6;
  const th = 22.0;
  const tcx = -12.7;
  const tcz = -3.0;

  const towerConcMat = makeTiledPBR(textures.concreteDark, 2.6, 6.2, { roughness: 0.65, metalness: 0.24 });
  const towerWinMat = makeTiledPBR(textures.windowCyberOffice, 2.0, 4.5, {
    emissive: new THREE.Color('#80e8ff'),
    emissiveIntensity: 1.15,
    metalness: 0.45,
    roughness: 0.24,
  });
  rig.neonMaterials.push({ material: towerWinMat, baseIntensity: 1.15, group: 'interior' });

  const towerCore = new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), towerConcMat);
  towerCore.position.set(tcx, th * 0.5 + 0.16, tcz);
  towerCore.castShadow = true;
  towerCore.receiveShadow = true;
  tower.add(towerCore);

  // Vertical brutalist concrete fins along south & west facades
  for (let i = 0; i < 5; i++) {
    const fx = -16.2 + i * 1.75;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.32, th - 3.0, 0.55), darkTrimMat);
    fin.position.set(fx, th * 0.5 + 1.4, 0.95);
    fin.castShadow = true;
    tower.add(fin);
    const finB = fin.clone();
    finB.position.z = -6.95;
    tower.add(finB);
  }
  addWindowPanel(tower, 6.5, 16.5, [tcx, 12.2, 0.82], 0, towerWinMat);
  addWindowPanel(tower, 6.5, 16.5, [tcx, 12.2, -6.82], Math.PI, towerWinMat);
  addWindowPanel(tower, 6.2, 16.5, [-8.78, 12.2, tcz], Math.PI / 2, towerWinMat);
  addWindowPanel(tower, 6.2, 16.5, [-16.62, 12.2, tcz], -Math.PI / 2, towerWinMat);

  // Neon vertical LED ribs running up tower corners
  const vStripCyan = new THREE.MeshStandardMaterial({
    color: '#071a26', emissive: new THREE.Color('#2cf2ff'), emissiveIntensity: 2.6,
  });
  const vStripMag = new THREE.MeshStandardMaterial({
    color: '#220616', emissive: new THREE.Color('#ff2e88'), emissiveIntensity: 2.4,
  });
  rig.neonMaterials.push(
    { material: vStripCyan, baseIntensity: 2.6, group: 'neon' },
    { material: vStripMag, baseIntensity: 2.4, group: 'neon' }
  );
  const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, th - 1.2, 0.14), vStripCyan);
  rib1.position.set(-8.74, th * 0.5 + 0.6, 0.9);
  const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, th - 1.2, 0.14), vStripMag);
  rib2.position.set(-16.64, th * 0.5 + 0.6, 0.9);
  tower.add(rib1, rib2);

  // Horizontal corporate sign ("新宿サイバー")
  addBladeSign(tower, textures.signs.h_cyber_tower, 6.4, 1.55, 0.34, [tcx, 4.9, 1.25], 0, 2.35, 'back');

  // Massive Rooftop Holographic Billboard ("東京 未来都市 // 2077") with animated scanlines shader!
  const gantry = new THREE.Group();
  // Lower gantry slightly onto tower terrace so hologram stays cleanly framed from street & aerial!
  gantry.position.set(tcx + 0.4, th - 0.15, -2.2);
  for (const gx of [-3.4, 0, 3.4]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.2, 0.22), brushedSteelMat);
    leg.position.set(gx, 1.6, 0);
    gantry.add(leg);
    const legBack = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.8, 0.14), darkSteelMat);
    legBack.position.set(gx, 1.5, -1.25);
    legBack.rotation.x = 0.62;
    gantry.add(legBack);
  }
  const holoMat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uMap: { value: textures.rooftopHolo },
      uTime: { value: 0 },
      uNeon: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uNeon;
      varying vec2 vUv;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float scan = 0.90 + 0.10 * sin(vUv.y * 130.0 - uTime * 8.0);
        float sweep = smoothstep(0.0, 0.08, 1.0 - abs(fract(uTime * 0.18) * 1.4 - 0.2 - vUv.y));
        vec3 col = tex.rgb * (1.28 + sweep * 0.55) * scan * uNeon;
        float alpha = tex.a * (0.28 + 0.68 * uNeon);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  holoMaterials.push(holoMat);
  const holoFrame = new THREE.Mesh(new THREE.BoxGeometry(8.9, 4.5, 0.16), darkSteelMat);
  holoFrame.position.set(0, 4.35, -0.05);
  holoFrame.material = new THREE.MeshStandardMaterial({ color: '#11161f', wireframe: false, roughness: 0.4, metalness: 0.8 });
  const holoFace = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 4.3), holoMat);
  holoFace.position.set(0, 4.35, 0.16);
  const holoBack = holoFace.clone();
  holoBack.position.z = -0.22;
  holoBack.rotation.y = Math.PI;
  // Thin border frame bars (hollow so hologram stays crisp & translucent!)
  const bTop = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.16, 0.22), darkSteelMat);
  bTop.position.set(0, 6.56, -0.02);
  const bBot = bTop.clone(); bBot.position.y = 2.14;
  gantry.add(holoFace, holoBack, bTop, bBot);
  gantry.rotation.y = 0.36;
  tower.add(gantry);

  addAntenna(tower, -15.4, th + 0.16, -5.6, 6.8);
  addWaterTank(tower, -10.8, th + 0.16, -5.2);
  addPipeRun(tower, -8.7, 0.1, 21.5, 0.1, 2, 'z');
  addACUnit(tower, [-11.5, 8.2, 0.98], 0);
  addACUnit(tower, [-13.8, 12.6, 0.98], 0);

  // Corrugated steel closed shutter on tower ground level
  const shutter = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 2.75, 0.14),
    makeTiledPBR(textures.corrugatedMetal, 1.5, 1.2, { color: '#586274', metalness: 0.65, roughness: 0.48 })
  );
  shutter.position.set(-13.4, 1.55, 0.84);
  tower.add(shutter);

  group.add(tower);

  // =========================================================================
  // 3. BACK CAPSULE HOTEL — "カプセル・ミライ"
  // Footprint: x in [-16.6, -5.2], z in [-16.6, -9.2], height 14.4m
  // =========================================================================
  const hotel = new THREE.Group();
  hotel.name = 'CapsuleHotelMirai';
  const hw = 11.4;
  const hd = 7.4;
  const hh = 14.4;
  const hotelMat = makeTiledPBR(textures.tileSlate, 3.2, 4.0, { roughness: 0.56, metalness: 0.25 });
  const hotelWinMat = makeTiledPBR(textures.windowDarkGlass, 3.0, 3.0, {
    emissive: new THREE.Color('#b68cff'),
    emissiveIntensity: 1.0,
    metalness: 0.4,
    roughness: 0.25,
  });
  rig.neonMaterials.push({ material: hotelWinMat, baseIntensity: 1.0, group: 'interior' });

  const hotelCore = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), hotelMat);
  hotelCore.position.set(-10.9, hh * 0.5 + 0.16, -12.9);
  hotelCore.castShadow = true;
  hotelCore.receiveShadow = true;
  hotel.add(hotelCore);

  // Stepped penthouse volume
  const pent = new THREE.Mesh(new THREE.BoxGeometry(5.8, 3.1, 4.6), heroBaseMat);
  pent.position.set(-13.2, hh + 1.7, -13.6);
  pent.castShadow = true;
  hotel.add(pent);

  addWindowPanel(hotel, 9.6, 10.2, [-10.9, 8.2, -9.18], 0, hotelWinMat);
  addWindowPanel(hotel, 9.6, 10.2, [-10.9, 8.2, -16.62], Math.PI, hotelWinMat);
  addWindowPanel(hotel, 5.8, 10.2, [-16.62, 8.2, -12.9], -Math.PI / 2, hotelWinMat);
  addWindowPanel(hotel, 5.8, 10.2, [-5.18, 8.2, -12.9], Math.PI / 2, hotelWinMat);

  addBladeSign(hotel, textures.signs.h_hotel_banner, 5.6, 1.45, 0.3, [-10.9, 4.2, -8.86], 0, 2.25, 'back');
  addBladeSign(hotel, textures.signs.v_capsule, 1.25, 4.8, 0.3, [-4.3, 9.2, -10.8], Math.PI / 2, 2.4, 'left');
  addACUnit(hotel, [-7.8, 5.6, -8.98], 0);
  addACUnit(hotel, [-12.6, 9.8, -16.82], Math.PI);
  addACUnit(hotel, [-8.4, 6.2, -16.82], Math.PI);
  addPipeRun(hotel, -6.2, -16.72, 14.0, 0.08, 2, 'x');
  addPipeRun(hotel, -14.8, -16.72, 14.0, 0.075, 2, 'x');
  // Rear service door, security lamp & vertical cyan accent strip (so 360 orbit rear looks rich!)
  const rearDoor = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.25, 0.12), darkSteelMat);
  rearDoor.position.set(-9.2, 1.3, -16.64);
  const rearLamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.12, 0.18),
    new THREE.MeshStandardMaterial({ color: '#fff2d8', emissive: '#ffaa55', emissiveIntensity: 2.2 })
  );
  rearLamp.position.set(-9.2, 2.65, -16.72);
  rig.neonMaterials.push({ material: rearLamp.material as THREE.MeshStandardMaterial, baseIntensity: 2.2, group: 'street' });
  const rearLight = new THREE.PointLight('#ffaa55', 8, 9, 2.0);
  rearLight.position.set(-9.2, 2.6, -17.3);
  const rearStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, hh - 1.5, 0.14),
    new THREE.MeshStandardMaterial({ color: '#100c20', emissive: '#9d6aff', emissiveIntensity: 2.1 })
  );
  rearStrip.position.set(-16.62, hh * 0.5 + 0.5, -16.62);
  rig.neonMaterials.push({ material: rearStrip.material as THREE.MeshStandardMaterial, baseIntensity: 2.1, group: 'neon' });
  hotel.add(rearDoor, rearLamp, rearLight, rearStrip);
  // Exterior fire ladder on rear wall
  for (const lx of [-11.3, -10.75]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 13.0, 6), brushedSteelMat);
    rail.position.set(lx, 7.6, -16.82);
    hotel.add(rail);
  }
  for (let ry = 1.6; ry <= 13.8; ry += 0.55) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.55, 6), brushedSteelMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(-11.025, ry, -16.82);
    hotel.add(rung);
  }
  addWaterTank(hotel, -7.8, hh + 0.16, -13.8);
  group.add(hotel);

  // =========================================================================
  // 4. NORTH IZAKAYA BUILDING — "居酒屋・蛍"
  // Footprint: x in [-3.4, 0.6], z in [-16.6, -9.2], height 11.8m
  // =========================================================================
  const izakaya = new THREE.Group();
  izakaya.name = 'IzakayaFirefly';
  const izMat = makeTiledPBR(textures.concreteWarm, 1.6, 3.6, { color: '#786870', roughness: 0.64 });
  const izCore = new THREE.Mesh(new THREE.BoxGeometry(4.0, 11.8, 7.4), izMat);
  izCore.position.set(-1.4, 6.06, -12.9);
  izCore.castShadow = true;
  izCore.receiveShadow = true;
  izakaya.add(izCore);

  addWindowPanel(izakaya, 5.8, 7.6, [0.62, 7.4, -12.9], Math.PI / 2, heroWinMat);
  addWindowPanel(izakaya, 2.8, 7.6, [-1.4, 7.4, -16.62], Math.PI, heroWinMat);
  addBladeSign(izakaya, textures.signs.v_izakaya, 1.2, 4.2, 0.3, [1.85, 7.65, -10.4], Math.PI / 2, 2.45, 'left');
  addBladeSign(izakaya, textures.signs.v_pharmacy, 1.05, 3.4, 0.28, [1.75, 8.2, -14.6], Math.PI / 2, 2.25, 'left');
  addBalcony(izakaya, 1.02, 4.1, -12.9, 5.6, 0.82, Math.PI / 2);
  addACUnit(izakaya, [0.8, 5.1, -11.4], Math.PI / 2);
  addACUnit(izakaya, [0.8, 5.1, -14.2], Math.PI / 2);
  addAntenna(izakaya, -2.2, 11.96, -14.8, 4.2);

  // Overhead Glowing Neon Bridge Sign spanning across the alley mouth!
  addBladeSign(izakaya, textures.signs.h_bridge, 3.2, 0.95, 0.34, [0.95, 4.95, -7.85], Math.PI / 2, 2.65, 'none');
  const bridgeTruss = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 3.1), darkSteelMat);
  bridgeTruss.position.set(0.55, 5.5, -7.85);
  izakaya.add(bridgeTruss);
  const bridgeTrussBot = bridgeTruss.clone();
  bridgeTrussBot.position.y = 4.4;
  izakaya.add(bridgeTrussBot);

  const alleyLight = new THREE.PointLight('#ff2e88', 11, 9.5, 2.0);
  alleyLight.position.set(-0.2, 4.3, -7.9);
  izakaya.add(alleyLight);
  rig.neonLights.push({ light: alleyLight, baseIntensity: 11, group: 'neon' });

  // Ground-floor alley details: Vending machines cleanly aligned inside alley corridor (zero wall clipping!)
  // Check: Hero tower z in [-6.5, 0.6], Shinjuku Tower x in [-16.6,-8.8], Capsule Hotel z in [-16.6,-9.2]
  addVendingMachine(group, [-7.65, 0.18, -7.85], Math.PI / 2, 'blue');
  addVendingMachine(group, [-1.4, 0.18, -8.82], 0, 'red');
  addVendingMachine(group, [-2.55, 0.18, -8.82], 0, 'blue');

  const crateMat = new THREE.MeshStandardMaterial({ color: '#1b5fa8', roughness: 0.55, metalness: 0.08 });
  const crateRedMat = new THREE.MeshStandardMaterial({ color: '#a82236', roughness: 0.55, metalness: 0.08 });
  for (let i = 0; i < 3; i++) {
    const cr = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.32, 0.42), i === 2 ? crateRedMat : crateMat);
    cr.position.set(-4.3 + (i === 1 ? 0.58 : 0), 0.34 + (i === 2 ? 0.32 : 0), -6.88);
    cr.castShadow = true;
    group.add(cr);
  }

  // Glossy wet alley puddle decal reflecting neon glow softly
  const alleyPuddle = new THREE.Mesh(
    new THREE.PlaneGeometry(6.8, 2.2),
    new THREE.MeshPhysicalMaterial({
      color: '#0e1422',
      roughness: 0.04,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    })
  );
  alleyPuddle.rotation.x = -Math.PI / 2;
  alleyPuddle.position.set(-3.2, 0.185, -7.85);
  group.add(alleyPuddle);

  // Alley catenary cables + hanging lanterns
  addCable(group, [-6.5, 6.2, -6.5], [-10.0, 6.4, -9.2], 0.72, 0.025);
  addCable(group, [-3.0, 5.4, -6.5], [-3.0, 5.6, -9.2], 0.55, 0.022);
  addCable(group, [-0.5, 7.1, -6.5], [-0.5, 7.2, -9.2], 0.5, 0.022);
  addCable(group, [-6.5, 8.8, -4.0], [-8.8, 9.2, -3.8], 0.45, 0.022);
  addLantern(group, [-1.4, 3.85, -7.85], 1, 0.9);
  addLantern(group, [-2.9, 3.72, -7.85], 0, 0.92);
  addLantern(group, [-4.5, 3.88, -7.85], 2, 0.88);

  group.add(izakaya);

  // =========================================================================
  // 5. NE QUADRANT — Low-rise Cyber Convenience Store ("サイバー・マート 24H")
  // Kept deliberately low (~5.6m) so hero sightline from SE stays wide open!
  // =========================================================================
  const mart = new THREE.Group();
  mart.name = 'CyberMartNE';
  const mCore = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 5.1, 13.8),
    makeTiledPBR(textures.concreteDark, 2.5, 1.4, { color: '#586478', roughness: 0.62 })
  );
  mCore.position.set(14.5, 2.71, -7.8);
  mCore.castShadow = true;
  mCore.receiveShadow = true;
  mart.add(mCore);

  // Bright backlit convenience store interior behind glass facing West onto cross street
  const martIntMat = makeNeonSignMat(textures.martInterior, 0.96, 'interior');
  const martGlassW = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 2.9), martIntMat);
  martGlassW.position.set(11.68, 1.8, -7.8);
  martGlassW.rotation.y = -Math.PI / 2;
  mart.add(martGlassW);

  // Glass overlay with subtle reflection
  const martReflect = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 2.9), glassMat);
  martReflect.position.set(11.65, 1.8, -7.8);
  martReflect.rotation.y = -Math.PI / 2;
  mart.add(martReflect);

  // Window mullions
  for (let mz = -13.2; mz <= -2.4; mz += 2.7) {
    const mul = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.0, 0.14), darkSteelMat);
    mul.position.set(11.64, 1.8, mz);
    mart.add(mul);
  }

  // Overhanging lit canopy + horizontal sign
  const martCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 13.2), darkTrimMat);
  martCanopy.position.set(11.35, 3.65, -7.8);
  martCanopy.castShadow = true;
  mart.add(martCanopy);
  addBladeSign(mart, textures.signs.h_mart, 8.8, 1.35, 0.24, [10.65, 4.18, -7.6], -Math.PI / 2, 1.85, 'none');

  const martLight = new THREE.PointLight('#6ae8ff', 8.5, 9.5, 2.0);
  martLight.position.set(10.1, 3.1, -7.6);
  mart.add(martLight);
  rig.neonLights.push({ light: martLight, baseIntensity: 8.5, group: 'interior' });

  // Rooftop AC bank
  const mAC = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.15, 1.8), brushedSteelMat);
  mAC.position.set(14.8, 5.82, -10.5);
  mAC.castShadow = true;
  mart.add(mAC);
  const mVent = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.2, 12), darkSteelMat);
  mVent.position.set(14.2, 5.85, -4.5);
  mart.add(mVent);
  rig.steamAnchors.push({
    position: new THREE.Vector3(14.2, 6.5, -4.5),
    scale: 0.9,
    tint: new THREE.Color('#80e8ff'),
    speed: 0.8,
  });

  // Sculpted Futuristic Cyber Sport-Bike parked cleanly on NE plaza apron (no guardrail clip!)
  const bike = new THREE.Group();
  bike.name = 'CyberMotorcycle';
  bike.position.set(11.2, 0.18, -1.65);
  bike.rotation.y = 0.42;
  const tireMat = new THREE.MeshStandardMaterial({ color: '#14171e', roughness: 0.78, metalness: 0.1 });
  const rimNeon = new THREE.MeshStandardMaterial({ color: '#181020', emissive: '#ff2e88', emissiveIntensity: 2.0 });
  const bikeCyanMat = new THREE.MeshStandardMaterial({ color: '#0c202a', emissive: '#2cf2ff', emissiveIntensity: 2.8 });
  rig.neonMaterials.push(
    { material: rimNeon, baseIntensity: 2.0, group: 'accent' },
    { material: bikeCyanMat, baseIntensity: 2.8, group: 'accent' }
  );
  const bikeBodyMat = new THREE.MeshPhysicalMaterial({
    color: '#1b2232', metalness: 0.78, roughness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.06,
  });
  for (const bz of [-0.72, 0.74]) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.09, 10, 22), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.position.set(0, 0.34, bz);
    tire.castShadow = true;
    bike.add(tire);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 12), brushedSteelMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(0, 0.34, bz);
    bike.add(hub);
    for (const sx of [-0.075, 0.075]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.014, 6, 18), rimNeon);
      rim.rotation.y = Math.PI / 2;
      rim.position.set(sx, 0.34, bz);
      bike.add(rim);
    }
  }
  // Extruded aerodynamic fairing profile
  const bikeShape = new THREE.Shape();
  bikeShape.moveTo(-0.78, 0.56);
  bikeShape.lineTo(-0.48, 0.82);
  bikeShape.lineTo(0.05, 0.72);
  bikeShape.lineTo(0.32, 0.98);
  bikeShape.lineTo(0.76, 0.88);
  bikeShape.lineTo(0.88, 0.62);
  bikeShape.lineTo(0.38, 0.42);
  bikeShape.lineTo(-0.45, 0.38);
  bikeShape.closePath();
  const fairingGeo = new THREE.ExtrudeGeometry(bikeShape, {
    depth: 0.28, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2,
  });
  fairingGeo.translate(0, 0, -0.14);
  fairingGeo.rotateY(-Math.PI / 2);
  const fairing = new THREE.Mesh(fairingGeo, bikeBodyMat);
  fairing.castShadow = true;
  bike.add(fairing);
  // Tinted windshield visor, handlebars, twin exhaust & LED eye
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.38), glassMat);
  visor.position.set(0, 1.05, 0.56);
  visor.rotation.x = -0.58;
  const bHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.64, 8), brushedSteelMat);
  bHandle.rotation.z = Math.PI / 2;
  bHandle.position.set(0, 0.98, 0.34);
  const bHead = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.06), bikeCyanMat);
  bHead.position.set(0, 0.82, 0.86);
  const bTail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.05), rimNeon);
  bTail.position.set(0, 0.72, -0.82);
  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.62, 8), brushedSteelMat);
  fork.position.set(0, 0.62, 0.62);
  fork.rotation.x = -0.38;
  for (const ex of [-0.17, 0.17]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.68, 8), brushedSteelMat);
    pipe.rotation.x = Math.PI / 2 + 0.16;
    pipe.position.set(ex, 0.42, -0.45);
    bike.add(pipe);
  }
  bike.add(visor, bHandle, bHead, bTail, fork);
  mart.add(bike);

  group.add(mart);

  // =========================================================================
  // 6. SW QUADRANT — Smart Glass Transit Shelter + Illuminated Zen Bamboo Planter
  // =========================================================================
  const sw = new THREE.Group();
  sw.name = 'SWTransitPlaza';

  const shelter = new THREE.Group();
  shelter.position.set(-4.2, 0.18, 12.8);
  for (const px of [-2.3, 0.0, 2.3]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 2.85, 10), darkSteelMat);
    post.position.set(px, 1.425, 0.75);
    post.castShadow = true;
    shelter.add(post);
  }
  const sRoof = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, 1.85), darkTrimMat);
  sRoof.position.set(0, 2.88, 0.12);
  sRoof.castShadow = true;
  shelter.add(sRoof);

  const sStrip = new THREE.Mesh(
    new THREE.BoxGeometry(4.9, 0.05, 0.08),
    new THREE.MeshStandardMaterial({ color: '#0b2230', emissive: '#2cf2ff', emissiveIntensity: 2.0 })
  );
  sStrip.position.set(0, 2.8, -0.72);
  rig.neonMaterials.push({ material: sStrip.material as THREE.MeshStandardMaterial, baseIntensity: 2.0, group: 'neon' });
  shelter.add(sStrip);

  const sGlass = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.35), glassMat);
  sGlass.position.set(0, 1.45, 0.72);
  shelter.add(sGlass);

  // Illuminated Tokyo transit map board
  const mapBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 1.0),
    makeNeonSignMat(textures.transitMap, 1.65, 'interior')
  );
  mapBoard.position.set(1.05, 1.45, 0.68);
  mapBoard.rotation.y = Math.PI;
  shelter.add(mapBoard);
  const mapBoardBack = mapBoard.clone();
  mapBoardBack.position.z = 0.76;
  mapBoardBack.rotation.y = 0;
  shelter.add(mapBoardBack);

  // Shelter bench
  const bench = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 0.44), warmWoodMat);
  bench.position.set(-0.6, 0.52, 0.25);
  shelter.add(bench);
  sw.add(shelter);

  // Illuminated Japanese Concrete Bamboo Planter
  const planter = new THREE.Group();
  planter.position.set(-11.8, 0.18, 14.3);
  const pBox = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.65, 2.6), heroBaseMat);
  pBox.position.y = 0.325;
  pBox.castShadow = true;
  pBox.receiveShadow = true;
  planter.add(pBox);
  const soil = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 2.2), new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.95 }));
  soil.position.y = 0.62;
  planter.add(soil);

  const bambooMat = new THREE.MeshStandardMaterial({ color: '#3b6842', roughness: 0.42, metalness: 0.06 });
  const leafMat = new THREE.MeshStandardMaterial({
    map: textures.bambooLeaf,
    alphaTest: 0.25,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.58,
    metalness: 0.02,
  });
  const leafCardGeo = new THREE.PlaneGeometry(0.95, 0.95);
  for (let i = 0; i < 12; i++) {
    const bx = -1.75 + rng() * 3.5;
    const bz = -0.8 + rng() * 1.6;
    const bh = 2.6 + rng() * 2.1;
    const leanX = (rng() - 0.5) * 0.42;
    const leanZ = (rng() - 0.5) * 0.42;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0.62, bz),
      new THREE.Vector3(bx + leanX * 0.35, 0.62 + bh * 0.55, bz + leanZ * 0.35),
      new THREE.Vector3(bx + leanX, 0.62 + bh, bz + leanZ),
    ]);
    const stalk = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.042, 7, false), bambooMat);
    stalk.castShadow = true;
    planter.add(stalk);

    // Authentic bamboo node rings along stalk
    for (let nd = 0.2; nd < 0.92; nd += 0.22) {
      const np = curve.getPoint(nd);
      const node = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.011, 5, 10), new THREE.MeshStandardMaterial({ color: '#27492d', roughness: 0.6 }));
      node.rotation.x = Math.PI / 2;
      node.position.copy(np);
      planter.add(node);
    }

    // Feathery crossed alpha-cutout bamboo leaf sprigs
    for (let lf = 0; lf < 4; lf++) {
      const lp = curve.getPoint(0.58 + lf * 0.12);
      const sprigPivot = new THREE.Group();
      sprigPivot.position.copy(lp);
      sprigPivot.rotation.set((rng() - 0.5) * 0.45, rng() * Math.PI * 2, (rng() - 0.5) * 0.45);
      const c1 = new THREE.Mesh(leafCardGeo, leafMat);
      c1.position.y = 0.32;
      const c2 = new THREE.Mesh(leafCardGeo, leafMat);
      c2.position.y = 0.32;
      c2.rotation.y = Math.PI * 0.52;
      sprigPivot.add(c1, c2);
      planter.add(sprigPivot);
    }
  }
  const planterUpLight = new THREE.PointLight('#3dffb5', 5.5, 6.2, 2.0);
  planterUpLight.position.set(0, 1.05, 0);
  planter.add(planterUpLight);
  rig.neonLights.push({ light: planterUpLight, baseIntensity: 5.5, group: 'neon' });
  sw.add(planter);

  // Small SW rear corner kiosk (low height 4.8m so orbiting feels balanced)
  const swKiosk = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 4.4, 3.0),
    makeTiledPBR(textures.concreteDark, 1.4, 1.4, { color: '#454e5e' })
  );
  swKiosk.position.set(-15.8, 2.36, 15.2);
  swKiosk.castShadow = true;
  swKiosk.receiveShadow = true;
  sw.add(swKiosk);
  const kTrim = new THREE.Mesh(
    new THREE.BoxGeometry(3.32, 0.12, 3.12),
    new THREE.MeshStandardMaterial({ color: '#102424', emissive: '#3dffb5', emissiveIntensity: 1.9 })
  );
  kTrim.position.set(-15.8, 4.46, 15.2);
  rig.neonMaterials.push({ material: kTrim.material as THREE.MeshStandardMaterial, baseIntensity: 1.9, group: 'neon' });
  sw.add(kTrim);

  group.add(sw);

  // =========================================================================
  // 7. SE OPEN FOREGROUND CORNER & STREET INFRASTRUCTURE
  // (Clear sightline into the NW hero corner!)
  // =========================================================================
  const infra = new THREE.Group();
  infra.name = 'StreetInfrastructure';

  // SE corner vending machines tucked back at x=15.5, facing West
  addVendingMachine(infra, [15.4, 0.18, 15.2], -Math.PI / 2, 'blue');
  addVendingMachine(infra, [15.4, 0.18, 16.35], -Math.PI / 2, 'red');

  // Sleek utility transformer box
  const uBox = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.25, 0.68), darkSteelMat);
  uBox.position.set(14.5, 0.8, 12.15);
  uBox.castShadow = true;
  infra.add(uBox);

  // Curved Japanese Street Lamps with volumetric light cones!
  const addStreetLamp = (x: number, z: number, rotY: number, colorHex = '#d8eaff') => {
    const lp = new THREE.Group();
    lp.position.set(x, 0.18, z);
    lp.rotation.y = rotY;

    const poleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 4.8, 0),
      new THREE.Vector3(0, 5.65, 0.45),
      new THREE.Vector3(0, 5.85, 1.35),
    ]);
    const pole = new THREE.Mesh(new THREE.TubeGeometry(poleCurve, 20, 0.085, 8, false), darkSteelMat);
    pole.castShadow = true;
    lp.add(pole);

    // Bolted steel base collar flange for grounded craft
    const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.36, 12), brushedSteelMat);
    baseCollar.position.y = 0.18;
    lp.add(baseCollar);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.62), brushedSteelMat);
    head.position.set(0, 5.86, 1.55);
    lp.add(head);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: new THREE.Color(colorHex), emissiveIntensity: 3.0,
    });
    rig.neonMaterials.push({ material: bulbMat, baseIntensity: 3.0, group: 'street' });
    const bulb = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.48), bulbMat);
    bulb.rotation.x = Math.PI / 2;
    bulb.position.set(0, 5.79, 1.55);
    lp.add(bulb);

    // Volumetric cone descending onto wet asphalt (subtle!)
    const coneMat = createVolumetricConeMaterial(colorHex, 0.075);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4, 5.7, 20, 1, true), coneMat);
    cone.position.set(0, 2.95, 1.55);
    lp.add(cone);
    rig.additiveCones.push({ material: coneMat, baseOpacity: 0.075, group: 'street' });

    const sLight = new THREE.SpotLight(colorHex, 12, 16, Math.PI * 0.32, 0.72, 1.85);
    sLight.position.set(0, 5.72, 1.55);
    sLight.target.position.set(0, 0, 1.55);
    lp.add(sLight, sLight.target);
    rig.neonLights.push({ light: sLight, baseIntensity: 12, group: 'street' });

    infra.add(lp);
  };

  addStreetLamp(1.1, 1.1, Math.PI * 0.25, '#cfeaff');
  addStreetLamp(10.9, 1.1, -Math.PI * 0.25, '#ffe6c4');
  addStreetLamp(1.1, 11.9, Math.PI * 0.75, '#ffd9b0');
  addStreetLamp(-10.5, 1.1, 0, '#9ee6ff');

  // Authentic Tokyo Pedestrian Guardrails along sidewalk edges (clear of crosswalk openings)
  const addGuardrail = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const g = new THREE.Group();
    g.position.set((x1 + x2) * 0.5, 0.18, (z1 + z2) * 0.5);
    g.rotation.y = angle;

    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, len, 8), whiteRailingMat);
    top.rotation.x = Math.PI / 2;
    top.position.y = 0.82;
    const mid = top.clone();
    mid.position.y = 0.44;
    g.add(top, mid);

    const posts = Math.max(2, Math.round(len / 1.4) + 1);
    for (let i = 0; i < posts; i++) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.84, 8), whiteRailingMat);
      p.position.set(0, 0.42, -len * 0.5 + (i / (posts - 1)) * len);
      g.add(p);
    }
    infra.add(g);
  };
  // Open gaps in front of Ramen shop entrance (x in [-4.5,-1.0]) and Cyber Mart entrance (z in [-11.5,-2.5])!
  addGuardrail(-14.5, 1.25, -6.2, 1.25);
  addGuardrail(14.0, 1.25, 17.5, 1.25);
  addGuardrail(-14.5, 11.75, -7.2, 11.75);
  addGuardrail(14.2, 11.75, 17.5, 11.75);
  addGuardrail(1.25, -14.5, 1.25, -9.5);
  addGuardrail(10.75, -14.5, 10.75, -12.6);

  // Glowing low cyber bollard lights on SE & SW corners
  const bollardMat = new THREE.MeshStandardMaterial({
    color: '#10202a', emissive: '#2cf2ff', emissiveIntensity: 2.2,
  });
  rig.neonMaterials.push({ material: bollardMat, baseIntensity: 2.2, group: 'accent' });
  for (const [bx, bz] of [[11.0, 11.9], [11.9, 11.9], [1.0, 12.1], [10.9, 1.0], [-10.0, 12.1]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.72, 10), darkSteelMat);
    b.position.set(bx, 0.54, bz);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.09, 10), bollardMat);
    ring.position.set(bx, 0.79, bz);
    infra.add(b, ring);
  }

  // Authentic Japanese Traffic Signal Gantry (linked to live TrafficPhase!)
  const makeTrafficArm = (x: number, z: number, rotY: number, axis: 'ew' | 'ns') => {
    const tf = new THREE.Group();
    tf.position.set(x, 0.18, z);
    tf.rotation.y = rotY;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.8, 10), darkSteelMat);
    pole.position.y = 2.9;
    pole.castShadow = true;
    const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.25, 10), brushedSteelMat);
    baseFlange.position.y = 0.125;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.068, 3.2, 8), darkSteelMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(1.6, 5.35, 0);
    tf.add(pole, baseFlange, arm);

    // Sleek Japanese horizontal signal housing box with sun visors
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.32, 0.24), darkTrimMat);
    box.position.set(2.68, 5.35, 0);
    tf.add(box);

    const makeLens = (lx: number, colHex: string) => {
      const mat = new THREE.MeshStandardMaterial({
        color: '#111418',
        emissive: new THREE.Color(colHex),
        emissiveIntensity: 0.12,
        roughness: 0.2,
      });
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.095, 14), mat);
      lens.position.set(2.68 + lx, 5.35, 0.126);
      const lensBack = lens.clone();
      lensBack.position.z = -0.126;
      lensBack.rotation.y = Math.PI;
      tf.add(lens, lensBack);
      return mat;
    };

    const gMat = makeLens(-0.30, '#24ff9c');
    const aMat = makeLens(0.0, '#ffba26');
    const rMat = makeLens(0.30, '#ff2644');
    if (axis === 'ew') {
      rig.trafficSignals.ewGreen.push(gMat);
      rig.trafficSignals.ewAmber.push(aMat);
      rig.trafficSignals.ewRed.push(rMat);
    } else {
      rig.trafficSignals.nsGreen.push(gMat);
      rig.trafficSignals.nsAmber.push(aMat);
      rig.trafficSignals.nsRed.push(rMat);
    }

    infra.add(tf);
  };
  // Positioned cleanly on outer intersection corners so hero camera sightlines stay 100% unobstructed!
  makeTrafficArm(-1.2, 12.0, Math.PI, 'ew');
  makeTrafficArm(10.9, 1.0, 0, 'ew');
  makeTrafficArm(1.0, -1.6, -Math.PI / 2, 'ns');
  makeTrafficArm(13.2, 11.9, Math.PI / 2, 'ns');

  group.add(infra);

  // =========================================================================
  // 8. DISTANT ATMOSPHERIC SKYLINE SILHOUETTES (deep fogged background ring)
  // =========================================================================
  const skylineGroup = new THREE.Group();
  skylineGroup.name = 'DistantSkyline';
  const skyMat = makeTiledPBR(textures.windowDarkGlass, 2.0, 4.0, {
    color: '#1b2438',
    emissive: new THREE.Color('#6ba6e8'),
    emissiveIntensity: 0.36,
    roughness: 0.92,
    envMapIntensity: 0.25,
  });
  rig.neonMaterials.push({ material: skyMat, baseIntensity: 0.42, group: 'interior' });

  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2 + (rng() - 0.5) * 0.14;
    const dist = 62 + rng() * 34;
    const sw2 = 9 + rng() * 14;
    const sd2 = 9 + rng() * 12;
    const sh2 = 24 + rng() * 48;
    const b = new THREE.Mesh(new THREE.BoxGeometry(sw2, sh2, sd2), skyMat);
    b.position.set(Math.cos(angle) * dist, sh2 * 0.5 - 12, Math.sin(angle) * dist);
    b.rotation.y = -angle;
    skylineGroup.add(b);

    if (rng() < 0.45) {
      const capCol = rng() < 0.5 ? '#2cf2ff' : '#ff2e88';
      const capMat = new THREE.MeshStandardMaterial({
        color: '#0e131e',
        emissive: new THREE.Color(capCol),
        emissiveIntensity: 1.4,
      });
      rig.neonMaterials.push({ material: capMat, baseIntensity: 1.4, group: 'neon' });
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(sw2 * 0.9, 0.45, sd2 * 0.9),
        capMat
      );
      cap.position.set(b.position.x, b.position.y + sh2 * 0.5 + 0.25, b.position.z);
      cap.rotation.y = b.rotation.y;
      skylineGroup.add(cap);
    }
  }

  return {
    group,
    holoMaterials,
    skylineGroup,
    dispose: () => {
      holoMaterials.forEach((m) => m.dispose());
    },
  };
}
