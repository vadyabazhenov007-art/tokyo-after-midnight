import * as THREE from 'three';
import { createRng } from '../utils/rng';
import type { SignRig } from '../types';

export interface WeatherSystem {
  group: THREE.Group;
  reflectionHideList: THREE.Object3D[];
  update: (elapsed: number, dt: number, rainIntensity: number, neonFactor: number, dawnAmount: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

export function createVolumetricConeMaterial(colorHex: string, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Smooth edge fade perpendicular to view ray
        float edge = pow(abs(dot(normalize(vNormalW), V)), 1.7);
        // Top-bright, soft fade to ground
        float grad = smoothstep(0.0, 0.25, vUv.y) * smoothstep(0.0, 0.85, vUv.y) * (0.4 + 0.6 * vUv.y);
        // Subtle diagonal shimmer from falling rain passing through beam
        float shimmer = 0.86 + 0.14 * sin(vUv.y * 28.0 + uTime * 9.0 + vWorldPos.x * 2.0);
        float alpha = edge * grad * uOpacity * shimmer;
        gl_FragColor = vec4(uColor * alpha * 1.4, alpha);
      }
    `,
  });
}

export function createWeatherSystem(rig: SignRig): WeatherSystem {
  const group = new THREE.Group();
  group.name = 'WeatherAndAtmosphere';
  const reflectionHideList: THREE.Object3D[] = [];
  const rng = createRng(777);

  // 1) Camera-facing cylindrical instanced rain streaks (looks thick & catches neon glow unlike 1px WebGL lines!)
  const rainCount = 3400;
  const streakGeo = new THREE.PlaneGeometry(1, 1);
  const rainOffsets = new Float32Array(rainCount * 3);
  const rainMeta = new Float32Array(rainCount * 3); // speed, len, phase
  const rainTint = new Float32Array(rainCount * 3);

  const tintPalette = [
    new THREE.Color('#9cd8ff'),
    new THREE.Color('#dceeff'),
    new THREE.Color('#70f2ff'),
    new THREE.Color('#ff8ec0'),
    new THREE.Color('#ffd090'),
  ];

  for (let i = 0; i < rainCount; i++) {
    rainOffsets[i * 3] = (rng() - 0.5) * 44;
    rainOffsets[i * 3 + 1] = rng() * 34;
    rainOffsets[i * 3 + 2] = (rng() - 0.5) * 44;
    rainMeta[i * 3] = 17 + rng() * 11; // fall speed m/s
    rainMeta[i * 3 + 1] = 0.85 + rng() * 1.15; // length m
    rainMeta[i * 3 + 2] = rng(); // seed
    const c = tintPalette[Math.floor(rng() * tintPalette.length)];
    rainTint[i * 3] = c.r;
    rainTint[i * 3 + 1] = c.g;
    rainTint[i * 3 + 2] = c.b;
  }

  const instRainGeo = new THREE.InstancedBufferGeometry();
  instRainGeo.index = streakGeo.index;
  instRainGeo.attributes.position = streakGeo.attributes.position;
  instRainGeo.attributes.uv = streakGeo.attributes.uv;
  instRainGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(rainOffsets, 3));
  instRainGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(rainMeta, 3));
  instRainGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(rainTint, 3));
  instRainGeo.instanceCount = rainCount;

  const rainUniforms = {
    uTime: { value: 0 },
    uRain: { value: 0.85 },
    uNeon: { value: 1.0 },
    uDawn: { value: 0.0 },
    uWind: { value: new THREE.Vector3(-0.14, -1.0, 0.06).normalize() },
  };

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: rainUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aOffset;
      attribute vec3 aMeta;
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uRain;
      uniform vec3 uWind;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vVisible;

      void main() {
        vUv = uv;
        vTint = aTint;
        vVisible = step(aMeta.z, clamp(uRain * 1.12, 0.0, 1.0));

        float fallH = 34.0;
        float speed = aMeta.x * (0.7 + 0.55 * uRain);
        float y = mod(aOffset.y - uTime * speed, fallH);
        vec3 basePos = vec3(
          aOffset.x + uWind.x * (fallH - y) * 0.45,
          y,
          aOffset.z + uWind.z * (fallH - y) * 0.45
        );

        vec3 toCam = normalize(cameraPosition - basePos);
        vec3 upDir = normalize(-uWind);
        vec3 rightDir = normalize(cross(upDir, toCam));

        float width = 0.017 + 0.012 * aMeta.z;
        float len = aMeta.y * (0.65 + 0.7 * uRain);
        vec3 worldPos = basePos + rightDir * (position.x * width) + upDir * (position.y * len);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRain;
      uniform float uNeon;
      uniform float uDawn;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vVisible;

      void main() {
        if (vVisible < 0.5) discard;
        // Tapered rain streak alpha
        float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
        across = pow(max(across, 0.0), 1.5);
        float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
        float a = across * along * (0.14 + 0.26 * uRain);
        vec3 col = mix(vec3(0.68, 0.78, 0.92), vTint, 0.65 * uNeon * (1.0 - uDawn * 0.45));
        col = mix(col, vec3(0.95, 0.82, 0.74), uDawn * 0.42);
        gl_FragColor = vec4(col * a * 1.45, a);
      }
    `,
  });

  const rainMesh = new THREE.Mesh(instRainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.name = 'RainStreaks';
  group.add(rainMesh);
  reflectionHideList.push(rainMesh);

  // 2) Delicate soft radial ground rain splash ripples (subtle micro-texture — no chalk rings!)
  const splashTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 30, 64, 64, 58);
    g.addColorStop(0.0, 'rgba(200, 232, 255, 0.0)');
    g.addColorStop(0.45, 'rgba(200, 232, 255, 0.0)');
    g.addColorStop(0.7, 'rgba(215, 240, 255, 0.62)');
    g.addColorStop(0.86, 'rgba(180, 224, 255, 0.14)');
    g.addColorStop(1.0, 'rgba(180, 224, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const splashCount = 220;
  const splashGeo = new THREE.PlaneGeometry(0.28, 0.28);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    map: splashTex,
    color: new THREE.Color('#a4d8ff'),
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashMesh.name = 'RainSplashes';
  const splashData = Array.from({ length: splashCount }, () => {
    const onRoad = rng() < 0.72;
    let x = (rng() - 0.5) * 34;
    let z = (rng() - 0.5) * 34;
    let y = 0.015;
    if (onRoad) {
      if (rng() < 0.5) {
        z = 1.8 + rng() * 9.4;
      } else {
        x = 1.8 + rng() * 8.4;
      }
      y = 0.016;
    } else {
      y = 0.194;
    }
    return { x, y, z, phase: rng(), speed: 1.5 + rng() * 1.4 };
  });
  group.add(splashMesh);
  reflectionHideList.push(splashMesh);

  // 3) Animated soft FBM steam plumes from manholes / subway grate / ramen exhaust
  const steamTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    g.addColorStop(0, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.45, 'rgba(215,230,255,0.18)');
    g.addColorStop(1, 'rgba(200,220,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();

  interface SteamPuff {
    sprite: THREE.Sprite;
    anchor: THREE.Vector3;
    scale: number;
    phase: number;
    speed: number;
    driftX: number;
    driftZ: number;
    baseTint: THREE.Color;
  }

  const steamPuffs: SteamPuff[] = [];
  for (const anchor of rig.steamAnchors) {
    const puffsPerAnchor = 7;
    for (let i = 0; i < puffsPerAnchor; i++) {
      const mat = new THREE.SpriteMaterial({
        map: steamTex,
        color: anchor.tint.clone(),
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.copy(anchor.position);
      group.add(sp);
      steamPuffs.push({
        sprite: sp,
        anchor: anchor.position,
        scale: anchor.scale,
        phase: i / puffsPerAnchor,
        speed: 0.22 * anchor.speed + rng() * 0.08,
        driftX: (rng() - 0.5) * 0.45 - 0.25,
        driftZ: (rng() - 0.5) * 0.35 + 0.15,
        baseTint: anchor.tint.clone(),
      });
    }
  }

  // 4) Floating ambient luminous mist/bokeh particles
  const moteCount = 180;
  const motePos = new Float32Array(moteCount * 3);
  const moteCol = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  const motePalette = [
    new THREE.Color('#2cf2ff'),
    new THREE.Color('#ff4090'),
    new THREE.Color('#ffba66'),
    new THREE.Color('#9cd8ff'),
  ];
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (rng() - 0.5) * 32;
    motePos[i * 3 + 1] = 0.6 + rng() * 14;
    motePos[i * 3 + 2] = (rng() - 0.5) * 32;
    const c = motePalette[Math.floor(rng() * motePalette.length)];
    moteCol[i * 3] = c.r;
    moteCol[i * 3 + 1] = c.g;
    moteCol[i * 3 + 2] = c.b;
    motePhase[i] = rng() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
  const moteUniforms = {
    uTime: { value: 0 },
    uNeon: { value: 1.0 },
    uDawn: { value: 0.0 },
  };
  const moteMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: moteUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aPhase;
      uniform float uTime;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = color;
        vec3 p = position;
        p.x += sin(uTime * 0.28 + aPhase) * 0.45;
        p.y += cos(uTime * 0.22 + aPhase * 1.3) * 0.35;
        p.z += sin(uTime * 0.19 + aPhase * 0.7) * 0.45;
        vTwinkle = 0.45 + 0.55 * sin(uTime * 1.4 + aPhase * 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(24.0 / -mv.z, 2.0, 9.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNeon;
      uniform float uDawn;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float soft = pow(1.0 - d, 2.2);
        vec3 col = mix(vec3(0.75, 0.85, 1.0), vColor, 0.8 * uNeon);
        col = mix(col, vec3(1.0, 0.82, 0.62), uDawn * 0.5);
        float a = soft * vTwinkle * mix(0.28, 0.16, uDawn);
        gl_FragColor = vec4(col * a * 1.3, a);
      }
    `,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'AtmosphericMotes';
  group.add(motes);
  reflectionHideList.push(motes);

  const dummy = new THREE.Object3D();

  return {
    group,
    reflectionHideList,
    update: (elapsed, dt, rainIntensity, neonFactor, dawnAmount) => {
      rainUniforms.uTime.value = elapsed;
      rainUniforms.uRain.value = rainIntensity;
      rainUniforms.uNeon.value = neonFactor;
      rainUniforms.uDawn.value = dawnAmount;

      moteUniforms.uTime.value = elapsed;
      moteUniforms.uNeon.value = neonFactor;
      moteUniforms.uDawn.value = dawnAmount;

      // Update ground splash ripples (delicate fading micro-ripples)
      splashMat.opacity = rainIntensity * 0.22;
      splashMat.color.set('#9fd8ff').lerp(new THREE.Color('#ffdfb8'), dawnAmount * 0.5);
      for (let i = 0; i < splashCount; i++) {
        const s = splashData[i];
        const active = (i / splashCount) <= rainIntensity * 1.05;
        if (!active) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          splashMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        s.phase = (s.phase + dt * s.speed * (0.65 + 0.55 * rainIntensity)) % 1;
        const sc = 0.25 + s.phase * 0.92;
        dummy.position.set(s.x, s.y, s.z);
        dummy.scale.set(sc, 1, sc);
        dummy.updateMatrix();
        splashMesh.setMatrixAt(i, dummy.matrix);
      }
      splashMesh.instanceMatrix.needsUpdate = true;

      // Update rising steam puffs
      const white = new THREE.Color('#d2dceb');
      const dawnTint = new THREE.Color('#ffd0b2');
      for (const p of steamPuffs) {
        p.phase = (p.phase + dt * p.speed) % 1;
        const t = p.phase;
        p.sprite.position.set(
          p.anchor.x + p.driftX * t * 3.0 + Math.sin(elapsed * 0.7 + t * 5) * 0.14,
          p.anchor.y + t * 3.4 * p.scale,
          p.anchor.z + p.driftZ * t * 3.0
        );
        const s = (0.7 + t * 2.25) * p.scale;
        p.sprite.scale.set(s, s, 1);
        const fade = Math.sin(t * Math.PI) * (0.14 + 0.08 * rainIntensity);
        (p.sprite.material as THREE.SpriteMaterial).opacity = fade;
        const c = (p.sprite.material as THREE.SpriteMaterial).color;
        c.copy(white).lerp(p.baseTint, neonFactor * 0.72).lerp(dawnTint, dawnAmount * 0.45);
      }

      // Volumetric light cones shader time update
      for (const cone of rig.additiveCones) {
        cone.material.uniforms.uTime.value = elapsed;
        const mul = cone.group === 'neon' ? neonFactor * (1 - dawnAmount * 0.55) : 1 - dawnAmount * 0.65;
        cone.material.uniforms.uOpacity.value = cone.baseOpacity * mul;
      }
    },
    dispose: () => {
      streakGeo.dispose();
      instRainGeo.dispose();
      rainMat.dispose();
      splashGeo.dispose();
      splashMat.dispose();
      splashTex.dispose();
      steamTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
    },
  };
}
