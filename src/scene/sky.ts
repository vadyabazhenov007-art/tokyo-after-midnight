import * as THREE from 'three';

export interface SkySystem {
  mesh: THREE.Mesh;
  update: (timeOfDay: number, neonFactor: number, rainIntensity: number, elapsed: number) => void;
  buildEnvMap: (renderer: THREE.WebGLRenderer, dawnAmount: number) => THREE.Texture;
  dispose: () => void;
}

export function createSkySystem(): SkySystem {
  const geo = new THREE.SphereGeometry(180, 32, 20);

  const uniforms = {
    uDawn: { value: 0 },
    uNeon: { value: 1 },
    uRain: { value: 0.85 },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.78, 0.14, -0.6).normalize() },
  };

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDawn;
      uniform float uNeon;
      uniform float uRain;
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        float up = max(d.y, 0.0);

        // Night Tokyo overcast sky reflecting neon haze
        vec3 nZenith = vec3(0.015, 0.025, 0.068);
        vec3 nMid = vec3(0.048, 0.045, 0.115);
        vec3 nHorizon = mix(vec3(0.065, 0.08, 0.15), vec3(0.16, 0.085, 0.22), uNeon);
        vec3 nGround = vec3(0.02, 0.025, 0.048);

        vec3 nightCol = mix(nHorizon, nMid, smoothstep(0.0, 0.28, up));
        nightCol = mix(nightCol, nZenith, smoothstep(0.24, 0.85, up));
        if (d.y < 0.0) {
          nightCol = mix(nHorizon, nGround, smoothstep(0.0, -0.55, d.y));
        }

        // Dawn sky: slate indigo -> dusty magenta -> glowing peach-gold
        vec3 dZenith = vec3(0.09, 0.13, 0.28);
        vec3 dMid = vec3(0.32, 0.21, 0.36);
        vec3 dHorizon = vec3(0.82, 0.44, 0.34);
        vec3 dGround = vec3(0.12, 0.09, 0.14);

        vec3 dawnCol = mix(dHorizon, dMid, smoothstep(0.0, 0.34, up));
        dawnCol = mix(dawnCol, dZenith, smoothstep(0.28, 0.88, up));
        if (d.y < 0.0) {
          dawnCol = mix(dHorizon * 0.45, dGround, smoothstep(0.0, -0.35, d.y));
        }

        // Warm sunrise glow near sun azimuth
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        dawnCol += vec3(1.1, 0.64, 0.36) * pow(sunDot, 7.0) * 0.65;
        dawnCol += vec3(1.5, 1.05, 0.68) * pow(sunDot, 64.0) * 0.85;

        vec3 col = mix(nightCol, dawnCol, uDawn);

        // Moving raincloud deck overhead
        if (d.y > 0.01) {
          vec2 cuv = d.xz / (d.y + 0.16) * 1.45 + vec2(uTime * 0.018, uTime * 0.008);
          float cl = fbm(cuv);
          float clMask = smoothstep(0.36, 0.78, cl) * smoothstep(0.01, 0.22, d.y);
          vec3 cloudNight = mix(vec3(0.03, 0.04, 0.09), vec3(0.20, 0.09, 0.24), uNeon * 0.7 * (1.0 - up * 0.7));
          // Subtle cyan belly glow from neon district below
          float az = sin(atan(d.z, d.x) * 2.0 + 1.0) * 0.5 + 0.5;
          cloudNight += mix(vec3(0.02, 0.16, 0.22), vec3(0.22, 0.04, 0.14), az) * uNeon * (0.28 + 0.25 * uRain) * (1.0 - up * 0.5);
          vec3 cloudDawn = mix(vec3(0.26, 0.24, 0.34), vec3(0.95, 0.58, 0.42), pow(sunDot, 3.0) * 0.85 + (1.0 - up) * 0.3);
          vec3 cloudCol = mix(cloudNight, cloudDawn, uDawn);
          col = mix(col, cloudCol, clMask * (0.45 + 0.45 * uRain));
        }

        // Subtle urban horizon haze band
        float hBand = exp(-abs(d.y) * 9.0);
        vec3 nBand = mix(vec3(0.04, 0.12, 0.18), vec3(0.19, 0.06, 0.16), 0.5 + 0.5 * sin(atan(d.z, d.x)));
        col += mix(nBand * uNeon * 0.32, vec3(0.55, 0.28, 0.24) * 0.28, uDawn) * hBand;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'SkyDome';

  // Lightweight procedural PMREM environment scene capturing colorful neon bounce panels + sky
  const buildEnvMap = (renderer: THREE.WebGLRenderer, dawnAmount: number): THREE.Texture => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();

    const envBg = new THREE.Color().lerpColors(new THREE.Color('#091020'), new THREE.Color('#3b2c42'), dawnAmount);
    envScene.background = envBg;

    const addPanel = (pos: [number, number, number], size: [number, number], color: string, intensity: number, lookAtOrigin = true) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(size[0], size[1]),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
      );
      m.position.set(pos[0], pos[1], pos[2]);
      if (lookAtOrigin) m.lookAt(0, 0, 0);
      envScene.add(m);
    };

    // Sky overhead dome fill
    addPanel([0, 12, 0], [32, 32], dawnAmount > 0.5 ? '#5b6c9e' : '#1b2b52', dawnAmount > 0.5 ? 2.2 : 1.5);
    // Warm dawn horizon or balanced neon accents (softened so horizontal sidewalks never turn flat pink!)
    addPanel([-14, 3, -10], [20, 10], dawnAmount > 0.5 ? '#ff9d6a' : '#2cf2ff', dawnAmount > 0.5 ? 2.6 : 1.35);
    addPanel([14, 4, -8], [18, 9], '#ff2e88', dawnAmount > 0.5 ? 0.9 : 0.85);
    addPanel([0, 3, 14], [22, 8], dawnAmount > 0.5 ? '#8ca8d8' : '#254a8a', 1.25);
    addPanel([-10, 2, 12], [12, 6], '#ffaa44', 1.1);
    // Dark asphalt bounce below
    addPanel([0, -10, 0], [32, 32], '#101420', 0.45);

    const rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
    return rt.texture;
  };

  return {
    mesh,
    update: (timeOfDay, neonFactor, rainIntensity, elapsed) => {
      uniforms.uDawn.value = timeOfDay;
      uniforms.uNeon.value = neonFactor;
      uniforms.uRain.value = rainIntensity;
      uniforms.uTime.value = elapsed;
    },
    buildEnvMap,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
