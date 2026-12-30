import type * as THREE from 'three';

export type CameraMode = 'cinematic' | 'free';
export type TimeOfDay = 'night' | 'dawn';

export interface SceneState {
  cameraMode: CameraMode;
  shotIndex: number;
  rainIntensity: number; // 0..1
  neonEnabled: boolean;
  timeOfDay: TimeOfDay;
  audioEnabled: boolean;
  hudHidden: boolean;
}

export interface NeonMaterialEntry {
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial | THREE.ShaderMaterial;
  baseIntensity: number;
  group: 'neon' | 'interior' | 'lantern' | 'accent' | 'street';
  flicker?: {
    speed: number;
    phase: number;
    strength: number;
    broken?: boolean;
  };
}

export interface NeonLightEntry {
  light: THREE.Light;
  baseIntensity: number;
  group: 'neon' | 'interior' | 'street';
  flicker?: {
    speed: number;
    phase: number;
    strength: number;
  };
}

export interface SignRig {
  neonMaterials: NeonMaterialEntry[];
  neonLights: NeonLightEntry[];
  additiveCones: Array<{ material: THREE.ShaderMaterial; baseOpacity: number; group: 'neon' | 'street' }>;
  spinners: THREE.Object3D[];
  steamAnchors: Array<{ position: THREE.Vector3; scale: number; tint: THREE.Color; speed: number }>;
  blinkers: Array<{ material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; phase: number; speed: number; base: number }>;
  trafficSignals: {
    nsGreen: THREE.MeshStandardMaterial[];
    nsAmber: THREE.MeshStandardMaterial[];
    nsRed: THREE.MeshStandardMaterial[];
    ewGreen: THREE.MeshStandardMaterial[];
    ewAmber: THREE.MeshStandardMaterial[];
    ewRed: THREE.MeshStandardMaterial[];
  };
}

export interface TrafficPhase {
  ewState: 'green' | 'amber' | 'red';
  nsState: 'green' | 'amber' | 'red';
}

export function createSignRig(): SignRig {
  return {
    neonMaterials: [],
    neonLights: [],
    additiveCones: [],
    spinners: [],
    steamAnchors: [],
    blinkers: [],
    trafficSignals: {
      nsGreen: [],
      nsAmber: [],
      nsRed: [],
      ewGreen: [],
      ewAmber: [],
      ewRed: [],
    },
  };
}
