import * as THREE from 'three';
import type { TextureLibrary } from './textures';
import type { SignRig } from '../types';

export interface CarLightUniform {
  pos: THREE.Vector3; // x, z, radius
  dir: THREE.Vector3; // dirX, dirZ, intensity
  color: THREE.Color;
}

export interface RoadSystem {
  group: THREE.Group;
  roadMesh: THREE.Mesh;
  reflectionRT: THREE.WebGLRenderTarget;
  updateReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    hideList: THREE.Object3D[]
  ) => void;
  updateUniforms: (
    elapsed: number,
    rainIntensity: number,
    neonFactor: number,
    dawnAmount: number,
    fogColor: THREE.Color,
    fogDensity: number,
    carLights: CarLightUniform[]
  ) => void;
  dispose: () => void;
}

const MAX_CAR_LIGHTS = 8;

export function createRoadSystem(textures: TextureLibrary, rig: SignRig): RoadSystem {
  const group = new THREE.Group();
  group.name = 'RoadAndPlinth';

  // HDR planar reflection render target
  const reflSize = 768;
  const reflectionRT = new THREE.WebGLRenderTarget(reflSize, reflSize, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const textureMatrix = new THREE.Matrix4();
  const virtualCamera = new THREE.PerspectiveCamera();
  const reflectorWorldPosition = new THREE.Vector3(0, 0, 0);
  const cameraWorldPosition = new THREE.Vector3();
  const rotationMatrix = new THREE.Matrix4();
  const lookAtPosition = new THREE.Vector3(0, 0, -1);
  const clipPlane = new THREE.Vector4();
  const view = new THREE.Vector3();
  const target = new THREE.Vector3();
  const q = new THREE.Vector4();
  const reflectorPlane = new THREE.Plane();
  const normal = new THREE.Vector3(0, 1, 0);

  // Car dynamic ground illumination arrays
  const carPosArr = Array.from({ length: MAX_CAR_LIGHTS }, () => new THREE.Vector3(999, 999, 1));
  const carDirArr = Array.from({ length: MAX_CAR_LIGHTS }, () => new THREE.Vector3(1, 0, 0));
  const carColArr = Array.from({ length: MAX_CAR_LIGHTS }, () => new THREE.Color(0x000000));

  const uniforms = {
    uAlbedo: { value: textures.roadAsphalt.map },
    uNormal: { value: textures.roadAsphalt.normalMap },
    uPuddle: { value: textures.roadAsphalt.puddleMap },
    uReflectMap: { value: reflectionRT.texture },
    uTextureMatrix: { value: textureMatrix },
    uTime: { value: 0 },
    uRain: { value: 0.85 },
    uNeon: { value: 1.0 },
    uDawn: { value: 0.0 },
    uFogColor: { value: new THREE.Color('#090d1b') },
    uFogDensity: { value: 0.017 },
    uCarPos: { value: carPosArr },
    uCarDir: { value: carDirArr },
    uCarCol: { value: carColArr },
  };

  const roadMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform mat4 uTextureMatrix;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec4 vReflUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflUv = uTextureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAlbedo;
      uniform sampler2D uNormal;
      uniform sampler2D uPuddle;
      uniform sampler2D uReflectMap;
      uniform float uTime;
      uniform float uRain;
      uniform float uNeon;
      uniform float uDawn;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uCarPos[${MAX_CAR_LIGHTS}];
      uniform vec3 uCarDir[${MAX_CAR_LIGHTS}];
      uniform vec3 uCarCol[${MAX_CAR_LIGHTS}];

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec4 vReflUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // Expanding raindrop concentric rings (returns xy normal offset)
      vec2 rainRippleCell(vec2 uv, float t, float seedOffset) {
        vec2 id = floor(uv);
        vec2 gv = fract(uv) - 0.5;
        float h = hash21(id + seedOffset);
        float phase = fract(t * (0.72 + h * 0.45) + h * 7.13);
        vec2 center = (vec2(hash21(id * 1.7 + seedOffset), hash21(id * 2.3 + seedOffset)) - 0.5) * 0.52;
        vec2 dVec = gv - center;
        float dist = length(dVec) + 0.0001;
        float radius = phase * 0.44;
        float wave = sin((dist - radius) * 58.0) * exp(-abs(dist - radius) * 26.0);
        float fade = (1.0 - phase) * smoothstep(0.0, 0.08, phase) * step(dist, 0.48);
        return (dVec / dist) * wave * fade;
      }

      void main() {
        vec3 baseCol = texture2D(uAlbedo, vUv).rgb;
        vec3 pData = texture2D(uPuddle, vUv).rgb;
        vec3 nTex = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;

        // Rain dynamically expands puddle coverage & wetness
        float wetBoost = mix(0.22, 1.0, uRain);
        float puddle = smoothstep(0.28, 0.72, pData.r * mix(0.62, 1.18, uRain));
        float wear = pData.g;

        // Multi-scale animated raindrop ripples in puddles
        vec2 rip = vec2(0.0);
        if (uRain > 0.03) {
          rip += rainRippleCell(vWorldPos.xz * 1.15, uTime, 3.1);
          rip += rainRippleCell(vWorldPos.xz * 1.95 + vec2(3.7, 1.9), uTime * 1.12, 17.7) * 0.7;
          rip += rainRippleCell(vWorldPos.xz * 3.1 + vec2(8.2, 5.4), uTime * 1.35, 31.3) * 0.45;
        }
        float ripScale = uRain * (0.28 + puddle * 0.72) * 0.028;

        // Surface normal (world space Y-up)
        vec3 microN = normalize(vec3(
          (nTex.x * (1.0 - puddle * 0.88)) * 0.55 + rip.x * (uRain * 3.4 * (0.3 + puddle * 0.7)),
          1.0,
          (nTex.y * (1.0 - puddle * 0.88)) * 0.55 + rip.y * (uRain * 3.4 * (0.3 + puddle * 0.7))
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NoV = max(dot(microN, V), 0.0);

        // Darken asphalt when wet
        float darken = mix(0.86, 0.54, wetBoost * (0.45 + puddle * 0.55));
        vec3 col = baseCol * darken;

        // Subtle base lighting (night moonlight vs dawn sky)
        vec3 ambientCol = mix(
          mix(vec3(0.11, 0.14, 0.24), vec3(0.15, 0.15, 0.28), uNeon),
          vec3(0.56, 0.46, 0.50),
          uDawn
        );
        col *= ambientCol * 2.15;

        // Subtle dawn sun grazing sheen across wet asphalt
        vec3 sunDir = normalize(vec3(-0.78, 0.22, -0.6));
        vec3 H = normalize(V + sunDir);
        float sunSpec = pow(max(dot(microN, H), 0.0), mix(18.0, 120.0, puddle));
        col += vec3(1.15, 0.68, 0.42) * sunSpec * uDawn * (0.25 + wetBoost * 0.55);

        // Planar HDR reflection with roughness-driven vertical cyberpunk streak blur
        vec2 reflCoord = vReflUv.xy / max(0.0001, vReflUv.w);
        vec2 distort = vec2(
          nTex.x * (1.0 - puddle) * 0.011 + rip.x * ripScale * 1.6,
          nTex.y * (1.0 - puddle) * 0.011 + rip.y * ripScale * 1.6
        );
        reflCoord += distort;

        float blurAmt = mix(0.016, 0.0014, puddle) * (0.55 + 0.45 * (1.0 - wear * 0.5));
        vec3 rSum = vec3(0.0);
        rSum += texture2D(uReflectMap, clamp(reflCoord + vec2(0.0, -blurAmt * 2.0), 0.002, 0.998)).rgb * 0.08;
        rSum += texture2D(uReflectMap, clamp(reflCoord + vec2(0.0, -blurAmt * 1.0), 0.002, 0.998)).rgb * 0.16;
        rSum += texture2D(uReflectMap, clamp(reflCoord + vec2(-blurAmt * 0.35, 0.0), 0.002, 0.998)).rgb * 0.14;
        rSum += texture2D(uReflectMap, clamp(reflCoord, 0.002, 0.998)).rgb * 0.24;
        rSum += texture2D(uReflectMap, clamp(reflCoord + vec2(blurAmt * 0.35, 0.0), 0.002, 0.998)).rgb * 0.14;
        rSum += texture2D(uReflectMap, clamp(reflCoord + vec2(0.0, blurAmt * 1.0), 0.002, 0.998)).rgb * 0.16;
        rSum += texture2D(uReflectMap, clamp(reflCoord + vec2(0.0, blurAmt * 2.0), 0.002, 0.998)).rgb * 0.08;

        // Schlick Fresnel enhanced by puddle coverage & rain intensity
        float f0 = mix(0.05, 0.32, puddle * wetBoost);
        float fresnel = f0 + (1.0 - f0) * pow(1.0 - NoV, 3.6);
        float reflStrength = clamp(fresnel * mix(0.45, 1.05, wetBoost) * mix(0.62, 1.28, puddle), 0.0, 0.96);

        // Gently boost bright reflected neon streaks without washing out dark sky
        vec3 reflCol = rSum * mix(0.95, 1.22, uNeon * (1.0 - uDawn * 0.45));
        col = mix(col, reflCol, reflStrength);

        // Local bounce pools from hero neon signs & ramen corner (warm amber / cyan / magenta)
        vec2 wp = vWorldPos.xz;
        float glowHero = exp(-dot(wp - vec2(1.2, 1.8), wp - vec2(1.2, 1.8)) / 24.0);
        float glowAmber = exp(-dot(wp - vec2(-3.2, 2.2), wp - vec2(-3.2, 2.2)) / 18.0);
        float glowMagenta = exp(-dot(wp - vec2(2.6, -2.5), wp - vec2(2.6, -2.5)) / 28.0);
        float glowMart = exp(-dot(wp - vec2(10.8, 1.5), wp - vec2(10.8, 1.5)) / 20.0);
        float sheenMul = (0.35 + puddle * 0.65) * wetBoost * (1.0 - uDawn * 0.45);
        col += vec3(0.04, 0.38, 0.52) * glowHero * uNeon * sheenMul * 0.45;
        col += vec3(0.55, 0.24, 0.06) * glowAmber * (0.4 + 0.6 * uNeon) * sheenMul * 0.42;
        col += vec3(0.48, 0.06, 0.26) * glowMagenta * uNeon * sheenMul * 0.40;
        col += vec3(0.08, 0.42, 0.48) * glowMart * uNeon * sheenMul * 0.38;

        // Dynamic car headlight & taillight pools projected directly on wet asphalt
        for (int i = 0; i < ${MAX_CAR_LIGHTS}; i++) {
          float intens = uCarDir[i].z;
          if (intens > 0.001) {
            vec2 toFrag = wp - uCarPos[i].xy;
            float dist = length(toFrag);
            float rad = uCarPos[i].z;
            if (dist < rad * 1.45) {
              vec2 fwd = normalize(uCarDir[i].xy + vec2(0.0001));
              float along = dot(toFrag, fwd);
              float across = dot(toFrag, vec2(-fwd.y, fwd.x));
              float cone = smoothstep(-0.6, 1.2, along) * exp(-abs(across) * abs(across) / (1.4 + max(0.0, along) * 0.55));
              float fall = exp(-dist * dist / (rad * rad * 0.45));
              float wetSpec = 0.55 + puddle * 0.75 + fresnel * 0.4;
              col += uCarCol[i] * cone * fall * intens * wetSpec;
            }
          }
        }

        // Crisp subtle rim brightening on raindrop ripple rings
        col += vec3(0.32, 0.42, 0.58) * length(rip) * uRain * (0.45 + 0.55 * puddle) * 0.35;

        // Exponential squared fog matching scene.fog
        float fogDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Main road slab plane (y = 0)
  const roadGeo = new THREE.PlaneGeometry(36, 36, 1, 1);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.y = 0.0;
  roadMesh.name = 'WetAsphaltRoad';
  group.add(roadMesh);

  // Sidewalk blocks (height 0.18m, sitting flush from y=-0.02 to y=0.18)
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkPaving.map,
    normalMap: textures.sidewalkPaving.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.sidewalkPaving.roughnessMap,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.55,
  });
  textures.sidewalkPaving.map.repeat.set(4, 4);
  textures.sidewalkPaving.normalMap.repeat.set(4, 4);
  textures.sidewalkPaving.roughnessMap.repeat.set(4, 4);

  const curbMat = new THREE.MeshStandardMaterial({
    map: textures.concreteDark.map,
    normalMap: textures.concreteDark.normalMap,
    roughnessMap: textures.concreteDark.roughnessMap,
    color: '#6b7588',
    roughness: 0.55,
    metalness: 0.12,
  });

  const tactileMat = new THREE.MeshStandardMaterial({
    map: textures.tactileYellow.map,
    normalMap: textures.tactileYellow.normalMap,
    roughnessMap: textures.tactileYellow.roughnessMap,
    roughness: 0.42,
    metalness: 0.05,
  });

  const addSidewalkBlock = (x1: number, x2: number, z1: number, z2: number, name: string) => {
    const w = x2 - x1;
    const d = z2 - z1;
    const cx = (x1 + x2) * 0.5;
    const cz = (z1 + z2) * 0.5;

    // Slight bevel effect: main slab + slightly wider lower curb lip
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), sidewalkMat);
    slab.position.set(cx, 0.08, cz);
    slab.receiveShadow = true;
    slab.castShadow = true;
    slab.name = name;
    group.add(slab);

    // Light concrete curb lip facing roads
    const curbH = 0.21;
    const curbThick = 0.24;
    if (Math.abs(x2 - 1.5) < 0.05) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(curbThick, curbH, d), curbMat);
      c.position.set(x2 - curbThick * 0.5, 0.085, cz);
      c.receiveShadow = true;
      group.add(c);
    }
    if (Math.abs(x1 - 10.5) < 0.05) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(curbThick, curbH, d), curbMat);
      c.position.set(x1 + curbThick * 0.5, 0.085, cz);
      c.receiveShadow = true;
      group.add(c);
    }
    if (Math.abs(z2 - 1.5) < 0.05) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, curbH, curbThick), curbMat);
      c.position.set(cx, 0.085, z2 - curbThick * 0.5);
      c.receiveShadow = true;
      group.add(c);
    }
    if (Math.abs(z1 - 11.5) < 0.05) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, curbH, curbThick), curbMat);
      c.position.set(cx, 0.085, z1 + curbThick * 0.5);
      c.receiveShadow = true;
      group.add(c);
    }
  };

  addSidewalkBlock(-18, 1.5, -18, 1.5, 'Sidewalk_NW');
  addSidewalkBlock(10.5, 18, -18, 1.5, 'Sidewalk_NE');
  addSidewalkBlock(-18, 1.5, 11.5, 18, 'Sidewalk_SW');
  addSidewalkBlock(10.5, 18, 11.5, 18, 'Sidewalk_SE');

  // Authentic Japanese yellow tactile braille strips (tenji) along every crosswalk edge
  const addTactileStrip = (x: number, z: number, lenX: number, lenZ: number) => {
    const texClone = textures.tactileYellow.map.clone();
    texClone.needsUpdate = true;
    texClone.repeat.set(Math.max(1, Math.round(lenX / 0.4)), Math.max(1, Math.round(lenZ / 0.4)));
    const m = tactileMat.clone();
    m.map = texClone;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(lenX, 0.018, lenZ), m);
    strip.position.set(x, 0.186, z);
    strip.receiveShadow = true;
    group.add(strip);
  };
  addTactileStrip(0.0, 0.92, 2.8, 0.42);
  addTactileStrip(0.92, 0.0, 0.42, 2.8);
  addTactileStrip(12.0, 0.92, 2.8, 0.42);
  addTactileStrip(11.08, 0.0, 0.42, 2.8);
  addTactileStrip(0.0, 12.08, 2.8, 0.42);
  addTactileStrip(0.92, 12.8, 0.42, 2.6);
  addTactileStrip(12.0, 12.08, 2.8, 0.42);
  addTactileStrip(11.08, 12.8, 0.42, 2.6);

  // Recessed glowing cyberpunk road LED studs ("cat's eyes") along center lines
  const studGeo = new THREE.BoxGeometry(0.18, 0.032, 0.18);
  const studCyanMat = new THREE.MeshStandardMaterial({
    color: '#0e1824',
    emissive: new THREE.Color('#2cf2ff'),
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  const studAmberMat = new THREE.MeshStandardMaterial({
    color: '#22140a',
    emissive: new THREE.Color('#ffaa3b'),
    emissiveIntensity: 1.9,
    roughness: 0.25,
  });
  rig.neonMaterials.push(
    { material: studCyanMat, baseIntensity: 2.2, group: 'accent' },
    { material: studAmberMat, baseIntensity: 1.9, group: 'street' }
  );

  for (let x = -16; x <= -1.2; x += 2.6) {
    const s = new THREE.Mesh(studGeo, studAmberMat);
    s.position.set(x, 0.014, 6.5);
    group.add(s);
  }
  for (let x = 13.4; x <= 16.5; x += 2.6) {
    const s = new THREE.Mesh(studGeo, studAmberMat);
    s.position.set(x, 0.014, 6.5);
    group.add(s);
  }
  for (let z = -15.5; z <= -1.2; z += 3.0) {
    const s = new THREE.Mesh(studGeo, studCyanMat);
    s.position.set(6.0, 0.014, z);
    group.add(s);
  }
  for (let z = 14.2; z <= 16.5; z += 2.2) {
    const s = new THREE.Mesh(studGeo, studCyanMat);
    s.position.set(6.0, 0.014, z);
    group.add(s);
  }

  // Raised 3D cast-iron manhole covers & drainage grates + steam anchors
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#28303c',
    roughness: 0.42,
    metalness: 0.85,
  });
  const manholeGeo = new THREE.CylinderGeometry(0.42, 0.44, 0.024, 24);
  const manholePositions: Array<[number, number, boolean]> = [
    [6.0, 6.5, true],
    [-4.5, 4.0, true],
    [3.5, 14.5, false],
    [14.0, 8.8, true],
  ];
  for (const [mx, mz, steamy] of manholePositions) {
    const mh = new THREE.Mesh(manholeGeo, ironMat);
    mh.position.set(mx, 0.002, mz);
    mh.receiveShadow = true;
    group.add(mh);

    if (steamy) {
      rig.steamAnchors.push({
        position: new THREE.Vector3(mx, 0.06, mz),
        scale: mx > 5 && mx < 7 ? 1.15 : 0.85,
        tint: new THREE.Color(mx > 10 ? '#6ad8ff' : mz > 5 ? '#9fc4ff' : '#ff98b8'),
        speed: 0.72 + (mx * 0.03),
      });
    }
  }

  // Subway ventilation grate on SE sidewalk corner
  const grateFrame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.04, 1.1), ironMat);
  grateFrame.position.set(13.2, 0.19, 13.0);
  group.add(grateFrame);
  for (let gx = -1.1; gx <= 1.1; gx += 0.22) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.048, 0.96), ironMat);
    bar.position.set(13.2 + gx, 0.195, 13.0);
    group.add(bar);
  }
  const grateGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.9),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#134c66').multiplyScalar(1.2) })
  );
  grateGlow.rotation.x = -Math.PI / 2;
  grateGlow.position.set(13.2, 0.184, 13.0);
  group.add(grateGlow);
  rig.steamAnchors.push({
    position: new THREE.Vector3(13.2, 0.28, 13.0),
    scale: 1.35,
    tint: new THREE.Color('#5be8ff'),
    speed: 0.65,
  });

  // Finished Architectural Diorama Cutaway Plinth (y = -1.85 to 0.0)
  const plinthMat = new THREE.MeshStandardMaterial({
    map: textures.concreteDark.map,
    normalMap: textures.concreteDark.normalMap,
    roughnessMap: textures.concreteDark.roughnessMap,
    color: '#202632',
    roughness: 0.68,
    metalness: 0.28,
  });
  const plinthCore = new THREE.Mesh(new THREE.BoxGeometry(36.3, 1.75, 36.3), plinthMat);
  plinthCore.position.y = -0.89;
  plinthCore.receiveShadow = true;
  plinthCore.name = 'DioramaPlinth';
  group.add(plinthCore);

  // Dark beveled bottom plinth collar
  const collarMat = new THREE.MeshStandardMaterial({
    color: '#0d111a',
    roughness: 0.45,
    metalness: 0.68,
  });
  const bottomCollar = new THREE.Mesh(new THREE.BoxGeometry(36.9, 0.28, 36.9), collarMat);
  bottomCollar.position.y = -1.78;
  group.add(bottomCollar);

  // Recessed glowing cyan/magenta rim strip along plinth edge for museum-grade diorama finish
  const rimCyanMat = new THREE.MeshStandardMaterial({
    color: '#081822',
    emissive: new THREE.Color('#2cf2ff'),
    emissiveIntensity: 1.35,
    roughness: 0.25,
  });
  const rimMagMat = new THREE.MeshStandardMaterial({
    color: '#200816',
    emissive: new THREE.Color('#ff2e88'),
    emissiveIntensity: 1.25,
    roughness: 0.25,
  });
  rig.neonMaterials.push(
    { material: rimCyanMat, baseIntensity: 1.35, group: 'accent' },
    { material: rimMagMat, baseIntensity: 1.25, group: 'accent' }
  );

  const rimNS = new THREE.BoxGeometry(36.5, 0.06, 0.08);
  const rimEW = new THREE.BoxGeometry(0.08, 0.06, 36.5);
  const rN = new THREE.Mesh(rimNS, rimCyanMat);
  rN.position.set(0, -1.62, -18.2);
  const rS = new THREE.Mesh(rimNS, rimCyanMat);
  rS.position.set(0, -1.62, 18.2);
  const rE = new THREE.Mesh(rimEW, rimMagMat);
  rE.position.set(18.2, -1.62, 0);
  const rW = new THREE.Mesh(rimEW, rimMagMat);
  rW.position.set(-18.2, -1.62, 0);
  group.add(rN, rS, rE, rW);

  // Exposed subterranean cutaway pipes on plinth edges under roads
  const pipeMat = new THREE.MeshStandardMaterial({ color: '#455164', roughness: 0.36, metalness: 0.85 });
  const rustPipeMat = new THREE.MeshStandardMaterial({ color: '#6b4938', roughness: 0.56, metalness: 0.7 });
  const pipeGeoEW = new THREE.CylinderGeometry(0.18, 0.18, 0.5, 14);
  const addCutawayPipes = (pos: THREE.Vector3, rot: THREE.Euler, mat: THREE.Material) => {
    const p = new THREE.Mesh(pipeGeoEW, mat);
    p.position.copy(pos);
    p.rotation.copy(rot);
    group.add(p);
  };
  for (const offset of [3.2, 4.1, 8.6]) {
    addCutawayPipes(new THREE.Vector3(18.22, -0.78, offset), new THREE.Euler(0, 0, Math.PI / 2), offset > 8 ? rustPipeMat : pipeMat);
    addCutawayPipes(new THREE.Vector3(-18.22, -0.78, offset), new THREE.Euler(0, 0, Math.PI / 2), offset < 4 ? rustPipeMat : pipeMat);
    addCutawayPipes(new THREE.Vector3(offset - 0.3, -0.92, 18.22), new THREE.Euler(Math.PI / 2, 0, 0), offset > 8 ? pipeMat : rustPipeMat);
    addCutawayPipes(new THREE.Vector3(offset - 0.3, -0.92, -18.22), new THREE.Euler(Math.PI / 2, 0, 0), pipeMat);
  }

  // Planar reflection update (mirrors Three.js Reflector math directly into HalfFloat HDR RT)
  const updateReflection = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    hideList: THREE.Object3D[]
  ) => {
    reflectorWorldPosition.set(0, 0.0, 0);
    cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);
    if (cameraWorldPosition.y <= 0.05) return;

    normal.set(0, 1, 0);
    view.subVectors(reflectorWorldPosition, cameraWorldPosition);
    if (view.dot(normal) > 0) return;

    view.reflect(normal).negate().add(reflectorWorldPosition);

    rotationMatrix.extractRotation(camera.matrixWorld);
    lookAtPosition.set(0, 0, -1).applyMatrix4(rotationMatrix).add(cameraWorldPosition);
    target.subVectors(reflectorWorldPosition, lookAtPosition).reflect(normal).negate().add(reflectorWorldPosition);

    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotationMatrix).reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.far = camera.far;
    virtualCamera.near = camera.near;
    virtualCamera.fov = camera.fov;
    virtualCamera.aspect = camera.aspect;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(virtualCamera.projectionMatrix);
    textureMatrix.multiply(virtualCamera.matrixWorldInverse);
    textureMatrix.multiply(roadMesh.matrixWorld);

    // Oblique near-plane clipping to keep underwater plinth out of reflection
    reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorldPosition);
    reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(
      reflectorPlane.normal.x,
      reflectorPlane.normal.y,
      reflectorPlane.normal.z,
      reflectorPlane.constant
    );

    const pm = virtualCamera.projectionMatrix;
    q.x = (Math.sign(clipPlane.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clipPlane.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    pm.elements[2] = clipPlane.x;
    pm.elements[6] = clipPlane.y;
    pm.elements[10] = clipPlane.z + 1.0 - 0.004;
    pm.elements[14] = clipPlane.w;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    const prevXr = renderer.xr.enabled;
    const prevToneMapping = renderer.toneMapping;

    const prevVis: Array<[THREE.Object3D, boolean]> = [[roadMesh, roadMesh.visible]];
    roadMesh.visible = false;
    for (const obj of hideList) {
      prevVis.push([obj, obj.visible]);
      obj.visible = false;
    }

    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    // Keep HDR linear output inside reflection RT so EffectComposer applies ACES + bloom once
    renderer.toneMapping = THREE.NoToneMapping;

    renderer.setRenderTarget(reflectionRT);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, virtualCamera);

    renderer.toneMapping = prevToneMapping;
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevAutoUpdate;
    renderer.setRenderTarget(prevTarget);

    for (const [obj, vis] of prevVis) {
      obj.visible = vis;
    }
  };

  return {
    group,
    roadMesh,
    reflectionRT,
    updateReflection,
    updateUniforms: (elapsed, rainIntensity, neonFactor, dawnAmount, fogColor, fogDensity, carLights) => {
      uniforms.uTime.value = elapsed;
      uniforms.uRain.value = rainIntensity;
      uniforms.uNeon.value = neonFactor;
      uniforms.uDawn.value = dawnAmount;
      uniforms.uFogColor.value.copy(fogColor);
      uniforms.uFogDensity.value = fogDensity;

      for (let i = 0; i < MAX_CAR_LIGHTS; i++) {
        const cl = carLights[i];
        if (cl) {
          carPosArr[i].copy(cl.pos);
          carDirArr[i].copy(cl.dir);
          carColArr[i].copy(cl.color);
        } else {
          carDirArr[i].z = 0;
        }
      }
    },
    dispose: () => {
      reflectionRT.dispose();
      roadGeo.dispose();
      roadMat.dispose();
    },
  };
}
