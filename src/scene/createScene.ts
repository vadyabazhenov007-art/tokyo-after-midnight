import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import type { CameraMode, SceneState, TimeOfDay, TrafficPhase } from '../types';
import { createSignRig } from '../types';
import { createTextureLibrary } from './textures';
import { createSkySystem } from './sky';
import { createRoadSystem } from './asphalt';
import { buildCity } from './buildings';
import { createVehicleSystem } from './vehicles';
import { createWeatherSystem } from './weather';
import { TokyoAudioEngine } from './audio';
import { clamp, lerp } from '../utils/rng';

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uDawn: { value: 0 },
    uNeon: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDawn;
    uniform float uNeon;
    varying vec2 vUv;

    float rand(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist2 = dot(centered, centered);

      // Subtle radial chromatic aberration at screen edges
      vec2 ca = centered * dist2 * 0.0055;
      float r = texture2D(tDiffuse, vUv + ca).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - ca).b;
      vec3 col = vec3(r, g, b);

      // Subtle split-tone cinematic color grade (cool teal shadows, warm amber highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 nShadow = vec3(0.95, 0.99, 1.05);
      vec3 nHigh = vec3(1.04, 0.99, 1.02);
      vec3 dShadow = vec3(0.98, 0.94, 1.04);
      vec3 dHigh = vec3(1.09, 0.99, 0.91);
      vec3 tint = mix(mix(nShadow, nHigh, smoothstep(0.18, 0.85, luma)), mix(dShadow, dHigh, smoothstep(0.18, 0.85, luma)), uDawn);
      col *= tint;

      // Gentle saturation boost for cyberpunk neon pop
      float sat = mix(1.12, 1.06, uDawn);
      col = mix(vec3(luma), col, sat);

      // Soft edge vignette
      float vig = smoothstep(0.92, 0.24, length(centered) * 1.32);
      col *= mix(0.68, 1.0, vig);

      // Ultra-fine animated film grain
      float grain = (rand(vUv * 850.0 + fract(uTime * 7.3)) - 0.5) * 0.018;
      col = max(vec3(0.0), col + grain);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export interface SceneController {
  getState: () => SceneState;
  setCameraMode: (mode: CameraMode) => void;
  setShotIndex: (index: number) => void;
  setRainIntensity: (val: number) => void;
  setNeonEnabled: (on: boolean) => void;
  setTimeOfDay: (time: TimeOfDay) => void;
  toggleAudio: () => Promise<boolean>;
  setHudHidden: (hidden: boolean) => void;
  playUiClick: (pitch?: number) => void;
  dispose: () => void;
}

export interface SceneDebugAPI {
  setCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  getCamera: () => { pos: number[]; target: number[] };
  setMode: (opts: Partial<SceneState>) => void;
  getState: () => SceneState;
  getStats: () => {
    fps: number;
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    errors: string[];
    elapsed: number;
  };
  waitFrames: (n?: number) => Promise<void>;
}

declare global {
  interface Window {
    __TOKYO_APP__?: SceneDebugAPI;
  }
}

export async function createTokyoScene(
  canvas: HTMLCanvasElement,
  onProgress: (pct: number, label: string) => void,
  onStateChange: (state: SceneState) => void
): Promise<SceneController> {
  const errors: string[] = [];
  window.addEventListener('error', (e) => errors.push(`error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => errors.push(`rejection: ${String(e.reason)}`));

  onProgress(12, 'Инициализация WebGL…');

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const fogColorNight = new THREE.Color('#090d1b');
  const fogColorNightNoNeon = new THREE.Color('#080b14');
  const fogColorDawn = new THREE.Color('#5a3d52');
  const fog = new THREE.FogExp2('#090d1b', 0.0145);
  scene.fog = fog;
  scene.background = fogColorNight.clone();

  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.25, 280);
  camera.position.set(18.6, 5.8, 22.8);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 5.5;
  controls.maxDistance = 58.0;
  controls.maxPolarAngle = Math.PI * 0.488;
  controls.minPolarAngle = 0.14;
  controls.target.set(-1.5, 5.2, -1.8);
  controls.update();

  // Wait briefly for web fonts (never blocks offline)
  onProgress(24, 'Загрузка типографики…');
  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 900))]);
  }

  const rig = createSignRig();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  onProgress(40, 'Генерация PBR-текстур и вывесок…');
  const textures = createTextureLibrary(maxAniso);

  onProgress(56, 'Построение неба и отражений…');
  const sky = createSkySystem();
  scene.add(sky.mesh);
  const envNight = sky.buildEnvMap(renderer, 0);
  const envDawn = sky.buildEnvMap(renderer, 1);
  scene.environment = envNight;
  scene.environmentIntensity = 0.58;

  // Main Lighting Rig
  const hemiLight = new THREE.HemisphereLight('#5e7fc2', '#1b1224', 0.68);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#8cb2f0', 1.35);
  keyLight.position.set(-22, 26, 18);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 88;
  const sc = 24;
  keyLight.shadow.camera.left = -sc;
  keyLight.shadow.camera.right = sc;
  keyLight.shadow.camera.top = sc;
  keyLight.shadow.camera.bottom = -sc;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.035;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#6b78c4', 0.26);
  rimLight.position.set(18, 22, -20);
  scene.add(rimLight);

  onProgress(68, 'Возведение зданий и асфальта…');
  const roadSystem = createRoadSystem(textures, rig);
  scene.add(roadSystem.group);

  const city = buildCity(textures, rig);
  scene.add(city.group);
  scene.add(city.skylineGroup);

  onProgress(82, 'Запуск трафика и дождя…');
  const vehicles = createVehicleSystem(textures);
  scene.add(vehicles.group);
  scene.add(vehicles.flyingGroup);

  const weather = createWeatherSystem(rig);
  scene.add(weather.group);

  // HDR Post-Processing Pipeline
  const rt = new THREE.WebGLRenderTarget(
    Math.floor(window.innerWidth * dpr),
    Math.floor(window.innerHeight * dpr),
    { type: THREE.HalfFloatType }
  );
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.32, // calibrated crisp neon halo — zero blown-out white glare
    0.48,
    0.92
  );
  const gradePass = new ShaderPass(CinematicGradeShader);
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(gradePass);
  composer.addPass(outputPass);

  const audio = new TokyoAudioEngine();

  // Interactive Scene State
  const state: SceneState = {
    cameraMode: 'cinematic',
    shotIndex: 0,
    rainIntensity: 0.85,
    neonEnabled: true,
    timeOfDay: 'night',
    audioEnabled: false,
    hudHidden: false,
  };

  let dawnSmooth = 0.0;
  let neonSmooth = 1.0;
  let rainSmooth = 0.85;
  let currentEnvDawn = false;
  let cinematicTimer = 0;
  let elapsed = 0;
  let lastFrameTime = performance.now();
  let fpsSmoothed = 60;
  let frameCount = 0;
  let disposed = false;
  let rafId = 0;
  const frameResolvers: Array<() => void> = [];

  // Switch to free camera seamlessly whenever the user grabs the canvas with mouse/touch
  const onUserPointerDown = () => {
    if (state.cameraMode === 'cinematic') {
      state.cameraMode = 'free';
      onStateChange({ ...state });
    }
  };
  canvas.addEventListener('pointerdown', onUserPointerDown);
  canvas.addEventListener('wheel', onUserPointerDown, { passive: true });

  // Resize handler
  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const newDpr = Math.min(window.devicePixelRatio || 1, 2);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(newDpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(newDpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  };
  window.addEventListener('resize', onResize);

  // Curated Cinematic Shots
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const computeCinematicCamera = (t: number, shot: number) => {
    if (shot === 0) {
      // Hero Street Corner — frames full corner ramen, neon blade signs, AND rooftop holo billboard!
      const sway = Math.sin(t * 0.20);
      desiredPos.set(18.6 + sway * 3.4, 5.8 + Math.sin(t * 0.16) * 1.0, 22.8 - Math.cos(t * 0.18) * 2.0);
      desiredTarget.set(-2.4, 7.2 + Math.sin(t * 0.14) * 0.35, -2.2);
    } else if (shot === 1) {
      // Low Wet Asphalt Reflection Glide — unobstructed crosswalk mirror view into ramen & neon towers!
      const sway = Math.sin(t * 0.22);
      desiredPos.set(11.4 + sway * 1.8, 1.42 + Math.sin(t * 0.28) * 0.14, 15.2 + Math.cos(t * 0.18) * 1.2);
      desiredTarget.set(-2.2, 4.8, -1.6);
    } else if (shot === 2) {
      // Alley & Overhead Neon Bridge Shot
      const sway = Math.sin(t * 0.24);
      desiredPos.set(8.8 + sway * 1.2, 3.8 + Math.sin(t * 0.19) * 0.35, -1.2 + Math.cos(t * 0.22) * 1.4);
      desiredTarget.set(-3.2, 5.2, -8.2);
    } else {
      // Elevated Full Diorama 360° Orbit — complete plinth + rooftop holo billboard in frame
      const ang = t * 0.14 + 0.72;
      desiredPos.set(Math.cos(ang) * 44.0, 21.5 + Math.sin(t * 0.21) * 2.2, Math.sin(ang) * 44.0);
      desiredTarget.set(-2.5, 8.2, -2.2);
    }
  };

  // Traffic Light Phase Cycle with 1.4s all-red clearance so crossing cars NEVER collide!
  const getTrafficPhase = (t: number): TrafficPhase => {
    const c = t % 20.8;
    if (c < 7.0) return { ewState: 'green', nsState: 'red' };
    if (c < 9.0) return { ewState: 'amber', nsState: 'red' };
    if (c < 10.4) return { ewState: 'red', nsState: 'red' };
    if (c < 17.4) return { ewState: 'red', nsState: 'green' };
    if (c < 19.4) return { ewState: 'red', nsState: 'amber' };
    return { ewState: 'red', nsState: 'red' };
  };

  const applyTrafficSignals = (phase: TrafficPhase) => {
    const setArr = (arr: THREE.MeshStandardMaterial[], on: boolean) => {
      for (const m of arr) m.emissiveIntensity = on ? 4.2 : 0.1;
    };
    setArr(rig.trafficSignals.ewGreen, phase.ewState === 'green');
    setArr(rig.trafficSignals.ewAmber, phase.ewState === 'amber');
    setArr(rig.trafficSignals.ewRed, phase.ewState === 'red');
    setArr(rig.trafficSignals.nsGreen, phase.nsState === 'green');
    setArr(rig.trafficSignals.nsAmber, phase.nsState === 'amber');
    setArr(rig.trafficSignals.nsRed, phase.nsState === 'red');
  };

  const fogColorCur = new THREE.Color();
  const keyColorNight = new THREE.Color('#7ca4e8');
  const keyColorDawn = new THREE.Color('#ffaf76');
  const hemiSkyNight = new THREE.Color('#4c6cb2');
  const hemiSkyDawn = new THREE.Color('#8a94c8');
  const hemiGndNight = new THREE.Color('#191224');
  const hemiGndDawn = new THREE.Color('#5a3936');

  const animate = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);

    const rawDt = (now - lastFrameTime) * 0.001;
    lastFrameTime = now;
    const dt = clamp(rawDt, 0.001, 0.05);
    elapsed += dt;
    if (rawDt > 0.0001) {
      fpsSmoothed = lerp(fpsSmoothed, 1 / rawDt, 0.06);
    }

    // Smooth atmospheric transitions
    const dawnTarget = state.timeOfDay === 'dawn' ? 1.0 : 0.0;
    const neonTarget = state.neonEnabled ? 1.0 : 0.0;
    dawnSmooth = lerp(dawnSmooth, dawnTarget, Math.min(1, dt * 2.2));
    neonSmooth = lerp(neonSmooth, neonTarget, Math.min(1, dt * 4.2));
    rainSmooth = lerp(rainSmooth, state.rainIntensity, Math.min(1, dt * 5.0));

    // Swap procedural PMREM environment smoothly at midpoint
    const wantDawnEnv = dawnSmooth > 0.5;
    if (wantDawnEnv !== currentEnvDawn) {
      currentEnvDawn = wantDawnEnv;
      scene.environment = wantDawnEnv ? envDawn : envNight;
    }
    scene.environmentIntensity = lerp(0.58, 0.88, dawnSmooth);

    // Sky, Fog & Main Lights
    sky.update(dawnSmooth, neonSmooth, rainSmooth, elapsed);

    const baseNightFog = fogColorNightNoNeon.clone().lerp(fogColorNight, neonSmooth);
    fogColorCur.copy(baseNightFog).lerp(fogColorDawn, dawnSmooth);
    fog.color.copy(fogColorCur);
    const fogDens = lerp(0.0115, 0.0175, rainSmooth) * lerp(1.0, 0.88, dawnSmooth);
    fog.density = fogDens;
    scene.background = fogColorCur;

    // Key sun / moonlight angle moves low to horizon at dawn!
    keyLight.position.set(lerp(-22, -32, dawnSmooth), lerp(26, 9.5, dawnSmooth), lerp(18, -22, dawnSmooth));
    keyLight.color.copy(keyColorNight).lerp(keyColorDawn, dawnSmooth);
    keyLight.intensity = lerp(1.28, 2.35, dawnSmooth);

    hemiLight.color.copy(hemiSkyNight).lerp(hemiSkyDawn, dawnSmooth);
    hemiLight.groundColor.copy(hemiGndNight).lerp(hemiGndDawn, dawnSmooth);
    hemiLight.intensity = lerp(lerp(0.45, 0.72, neonSmooth), 1.05, dawnSmooth);

    rimLight.intensity = lerp(0.26 * neonSmooth + 0.14, 0.42, dawnSmooth);
    rimLight.color.set(dawnSmooth > 0.5 ? '#ff9f78' : '#6b78c4');

    renderer.toneMappingExposure = lerp(lerp(0.92, 1.04, neonSmooth), 1.02, dawnSmooth);

    // Update bloom & grading pass parameters
    bloomPass.strength = lerp(lerp(0.14, 0.34, neonSmooth), 0.26, dawnSmooth);
    gradePass.uniforms.uTime.value = elapsed;
    gradePass.uniforms.uDawn.value = dawnSmooth;
    gradePass.uniforms.uNeon.value = neonSmooth;

    // Neon signage, lanterns, interiors & flicker physics
    for (const entry of rig.neonMaterials) {
      let mul = 1.0;
      if (entry.group === 'neon' || entry.group === 'accent') {
        mul = neonSmooth * lerp(1.0, 0.76, dawnSmooth);
      } else if (entry.group === 'lantern') {
        mul = lerp(0.18, 1.0, neonSmooth) * lerp(1.0, 0.8, dawnSmooth);
      } else if (entry.group === 'interior') {
        mul = lerp(0.45, 1.0, neonSmooth) * lerp(1.0, 0.72, dawnSmooth);
      } else if (entry.group === 'street') {
        mul = lerp(1.0, 0.38, dawnSmooth);
      }

      if (entry.flicker && neonSmooth > 0.25) {
        const f = entry.flicker;
        if (f.broken) {
          const wave = Math.sin(elapsed * f.speed + f.phase) * Math.sin(elapsed * 4.7 + 0.4);
          mul *= wave > 0.78 ? 1.0 - f.strength * 2.2 : 0.96 + 0.04 * wave;
        } else {
          mul *= 1.0 - f.strength * (0.5 + 0.5 * Math.sin(elapsed * f.speed + f.phase));
        }
      }

      const mat = entry.material as THREE.MeshStandardMaterial;
      if ('emissiveIntensity' in mat) {
        mat.emissiveIntensity = entry.baseIntensity * mul;
      }
      if (entry.group === 'neon' && mat.color && 'map' in mat && mat.map) {
        const dim = lerp(0.32, 1.0, neonSmooth);
        mat.color.setRGB(dim, dim, dim * 1.08);
      }
    }

    for (const nl of rig.neonLights) {
      let mul = 1.0;
      if (nl.group === 'neon') mul = neonSmooth * lerp(1.0, 0.55, dawnSmooth);
      else if (nl.group === 'interior') mul = lerp(0.38, 1.0, neonSmooth) * lerp(1.0, 0.65, dawnSmooth);
      else if (nl.group === 'street') mul = lerp(1.0, 0.32, dawnSmooth);

      if (nl.flicker && neonSmooth > 0.25) {
        const wave = Math.sin(elapsed * nl.flicker.speed + nl.flicker.phase) * Math.sin(elapsed * 4.7 + 0.4);
        mul *= wave > 0.78 ? 1.0 - nl.flicker.strength * 2.0 : 1.0;
      }
      nl.light.intensity = nl.baseIntensity * mul;
    }

    // Hologram rooftop billboard shader uniforms
    for (const hm of city.holoMaterials) {
      hm.uniforms.uTime.value = elapsed;
      hm.uniforms.uNeon.value = neonSmooth * lerp(1.0, 0.78, dawnSmooth);
    }

    // Spinning AC fans
    for (let i = 0; i < rig.spinners.length; i++) {
      rig.spinners[i].rotation.z += dt * (4.5 + (i % 3) * 1.4);
    }

    // Rooftop red aviation beacons
    for (const bl of rig.blinkers) {
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * bl.speed + bl.phase), 4.0);
      const col = new THREE.Color('#ff1c3c').multiplyScalar(0.35 + pulse * bl.base);
      bl.material.color.copy(col);
    }

    // Traffic signals & moving vehicles
    const tPhase = getTrafficPhase(elapsed);
    applyTrafficSignals(tPhase);
    const carLights = vehicles.update(dt, elapsed, tPhase, dawnSmooth, (speedFactor, pan) => {
      audio.triggerCarWhoosh(speedFactor, pan);
    });

    // Weather particles, splashes, steam plumes & volumetric cones
    weather.update(elapsed, dt, rainSmooth, neonSmooth, dawnSmooth, camera);

    // Soundscape update
    audio.update(dt, elapsed, rainSmooth, neonSmooth);

    // Camera motion
    if (state.cameraMode === 'cinematic') {
      cinematicTimer += dt;
      computeCinematicCamera(cinematicTimer, state.shotIndex);
      camera.position.lerp(desiredPos, Math.min(1, dt * 2.1));
      controls.target.lerp(desiredTarget, Math.min(1, dt * 2.5));
      camera.lookAt(controls.target);
    } else {
      controls.update();
    }

    // Update real-time planar HDR reflection pass for wet asphalt
    roadSystem.updateUniforms(elapsed, rainSmooth, neonSmooth, dawnSmooth, fogColorCur, fogDens, carLights);
    roadSystem.updateReflection(renderer, scene, camera, weather.reflectionHideList);

    // Render final frame through HDR bloom + cinematic grade + ACES OutputPass
    composer.render();

    frameCount++;
    if (frameResolvers.length > 0) {
      const copy = frameResolvers.splice(0, frameResolvers.length);
      copy.forEach((fn) => fn());
    }
  };

  // Public controller API
  const controller: SceneController = {
    getState: () => ({ ...state }),
    setCameraMode: (mode) => {
      state.cameraMode = mode;
      onStateChange({ ...state });
    },
    setShotIndex: (index) => {
      state.shotIndex = ((index % 4) + 4) % 4;
      state.cameraMode = 'cinematic';
      onStateChange({ ...state });
    },
    setRainIntensity: (val) => {
      state.rainIntensity = clamp(val, 0, 1);
      onStateChange({ ...state });
    },
    setNeonEnabled: (on) => {
      state.neonEnabled = on;
      onStateChange({ ...state });
    },
    setTimeOfDay: (time) => {
      state.timeOfDay = time;
      document.body.classList.toggle('theme-dawn', time === 'dawn');
      onStateChange({ ...state });
    },
    toggleAudio: async () => {
      const next = !state.audioEnabled;
      const ok = await audio.setEnabled(next);
      state.audioEnabled = ok;
      if (ok) audio.playClick(740);
      onStateChange({ ...state });
      return ok;
    },
    setHudHidden: (hidden) => {
      state.hudHidden = hidden;
      document.body.classList.toggle('hud-hidden', hidden);
      onStateChange({ ...state });
    },
    playUiClick: (pitch = 620) => audio.playClick(pitch),
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointerdown', onUserPointerDown);
      canvas.removeEventListener('wheel', onUserPointerDown);
      controls.dispose();
      audio.dispose();
      roadSystem.dispose();
      weather.dispose();
      city.dispose();
      vehicles.dispose();
      sky.dispose();
      textures.dispose();
      envNight.dispose();
      envDawn.dispose();
      rt.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };

  // Expose debug/E2E API
  window.__TOKYO_APP__ = {
    setCamera: (pos, target) => {
      state.cameraMode = 'free';
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
      onStateChange({ ...state });
    },
    getCamera: () => ({
      pos: [camera.position.x, camera.position.y, camera.position.z],
      target: [controls.target.x, controls.target.y, controls.target.z],
    }),
    setMode: (opts) => {
      if (opts.cameraMode !== undefined) controller.setCameraMode(opts.cameraMode);
      if (opts.shotIndex !== undefined) controller.setShotIndex(opts.shotIndex);
      if (opts.rainIntensity !== undefined) controller.setRainIntensity(opts.rainIntensity);
      if (opts.neonEnabled !== undefined) controller.setNeonEnabled(opts.neonEnabled);
      if (opts.timeOfDay !== undefined) controller.setTimeOfDay(opts.timeOfDay);
      if (opts.hudHidden !== undefined) controller.setHudHidden(opts.hudHidden);
      if (opts.timeOfDay !== undefined) dawnSmooth = opts.timeOfDay === 'dawn' ? 1 : 0;
      if (opts.neonEnabled !== undefined) neonSmooth = opts.neonEnabled ? 1 : 0;
      if (opts.rainIntensity !== undefined) rainSmooth = clamp(opts.rainIntensity, 0, 1);
    },
    getState: () => controller.getState(),
    getStats: () => ({
      fps: Math.round(fpsSmoothed),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      errors: [...errors],
      elapsed,
    }),
    waitFrames: (n = 2) =>
      new Promise<void>((resolve) => {
        let left = Math.max(1, n);
        const tick = () => {
          left--;
          if (left <= 0) resolve();
          else frameResolvers.push(tick);
        };
        frameResolvers.push(tick);
      }),
  };

  // Pre-position hero camera cleanly before first visible frame
  computeCinematicCamera(0, 0);
  camera.position.copy(desiredPos);
  controls.target.copy(desiredTarget);
  camera.lookAt(controls.target);

  onProgress(96, 'Компиляция шейдеров…');
  // Render initial warm-up frame
  rafId = requestAnimationFrame(animate);
  await new Promise<void>((resolve) => frameResolvers.push(resolve));
  if (frameCount >= 1) {
    onProgress(100, 'Готово');
  }

  return controller;
}
