import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import type { AssistantState } from '../types/assistant';
import {
  GESTURE_DURATIONS_SEC,
  type AvatarEmotion,
  type AvatarGesture,
} from './emotions';
import {
  createFallbackAvatar,
  type FallbackAvatarHandle,
} from './fallbackAvatar';

export type AvatarStatusCallback = (info: {
  source: 'fallback' | 'vrm';
  label: string;
}) => void;

export interface VrmSceneOptions {
  container: HTMLElement;
  getVolume: () => number;
  ecoMode: boolean;
  onStatusChange?: AvatarStatusCallback;
}

/**
 * Decoupled Three.js + @pixiv/three-vrm scene controller.
 * - Handles VRM 0.x & 1.0 loading, clean disposal, and procedural fallback avatar.
 * - Caps DPR and pauses rendering when tab is hidden (4 GB RAM Android tablet friendly).
 * - Drives breathing, natural blinking, state-based head posture, and volume lip-sync (aa / oh).
 */
export class VrmSceneController {
  private readonly container: HTMLElement;
  private readonly getVolume: () => number;
  private readonly onStatusChange?: AvatarStatusCallback;

  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  private renderer: THREE.WebGLRenderer;
  private readonly clock = new THREE.Clock();
  private readonly loader = new GLTFLoader();
  private readonly resizeObserver: ResizeObserver;

  private vrm: VRM | null = null;
  private fallbackAvatar: FallbackAvatarHandle | null = null;
  private state: AssistantState = 'idle';
  private ecoMode: boolean;
  private disposed = false;
  private rafId: number | null = null;

  // Pointer parallax
  private pointerX = 0;
  private pointerY = 0;

  // Blink state
  private nextBlinkAt = 2.8;
  private blinkPhase = -1; // -1 means open

  // Smoothed lip-sync volume & facial expressions
  private smoothVolume = 0;
  private smoothEmotions: Record<
    Exclude<AvatarEmotion, 'neutral' | 'shy'>,
    number
  > = {
    happy: 0.08,
    sad: 0,
    surprised: 0,
    angry: 0,
    relaxed: 0,
  };
  private emotion: AvatarEmotion = 'neutral';
  private emotionExpiresAt = 0;
  private activeGesture: Exclude<AvatarGesture, 'none'> | null = null;
  private gestureElapsed = 0;
  private gestureDuration = 0;
  private hipsBaseX = 0;
  private hipsBaseY = 0;
  private elapsed = 0;

  constructor(options: VrmSceneOptions) {
    this.container = options.container;
    this.getVolume = options.getVolume;
    this.ecoMode = options.ecoMode;
    this.onStatusChange = options.onStatusChange;

    this.loader.register((parser) => new VRMLoaderPlugin(parser));

    this.renderer = this.createRenderer(this.ecoMode);
    this.container.appendChild(this.renderer.domElement);

    this.setupLights();
    this.camera.position.set(0, 1.38, 1.48);
    this.camera.lookAt(0, 1.34, 0);

    // Wait for AvatarCanvas to attempt loading IndexedDB / public/avatar.vrm
    // before showing the fallback avatar (avoids a flash on page load).
    this.handleResize();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    window.addEventListener('pointermove', this.handlePointerMove, {
      passive: true,
    });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.startLoop();
  }

  private createRenderer(ecoMode: boolean): THREE.WebGLRenderer {
    const renderer = new THREE.WebGLRenderer({
      antialias: !ecoMode,
      alpha: true,
      powerPreference: ecoMode ? 'low-power' : 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, ecoMode ? 1.25 : 2),
    );
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    return renderer;
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 0.95);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(1.4, 2.2, 2.1);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x5eead4, 0.75);
    rim.position.set(-1.6, 1.8, -1.5);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0x93c5fd, 0.35);
    fill.position.set(-1.2, 0.9, 1.4);
    this.scene.add(fill);
  }

  setAssistantState(state: AssistantState): void {
    this.state = state;
  }

  setEmotion(emotion: AvatarEmotion, durationMs = 6000): void {
    this.emotion = emotion;
    this.emotionExpiresAt =
      emotion === 'neutral' ? 0 : this.elapsed + durationMs / 1000;
  }

  playGesture(gesture: AvatarGesture): void {
    if (gesture === 'none') {
      this.activeGesture = null;
      this.gestureElapsed = 0;
      this.gestureDuration = 0;
      return;
    }
    this.activeGesture = gesture;
    this.gestureElapsed = 0;
    this.gestureDuration = GESTURE_DURATIONS_SEC[gesture];

    // Pair cheerful / energetic gestures with matching expressions
    if (gesture === 'wave' || gesture === 'cheer' || gesture === 'motivated') {
      this.setEmotion('happy', (this.gestureDuration + 1.2) * 1000);
    }
  }

  setEcoMode(ecoMode: boolean): void {
    if (this.ecoMode === ecoMode) return;
    this.ecoMode = ecoMode;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, ecoMode ? 1.25 : 2),
    );
  }

  private mountFallback(): void {
    this.clearCurrentAvatar();
    const avatar = createFallbackAvatar();
    this.scene.add(avatar.group);
    this.fallbackAvatar = avatar;
    this.camera.position.set(0, 1.38, 1.52);
    this.camera.lookAt(0, 1.32, 0);
    this.onStatusChange?.({
      source: 'fallback',
      label: 'Avatar de secours',
    });
  }

  useFallbackAvatar(): void {
    this.mountFallback();
  }

  private clearCurrentAvatar(): void {
    if (this.vrm) {
      this.scene.remove(this.vrm.scene);
      VRMUtils.deepDispose(this.vrm.scene);
      this.vrm = null;
    }
    if (this.fallbackAvatar) {
      this.scene.remove(this.fallbackAvatar.group);
      this.fallbackAvatar.dispose();
      this.fallbackAvatar = null;
    }
  }

  async loadVrmFromUrl(url: string, label = 'avatar.vrm'): Promise<void> {
    const gltf = await this.loader.loadAsync(url);
    this.applyLoadedVrm(gltf.userData.vrm as VRM | undefined, label);
  }

  async loadVrmFromBuffer(
    buffer: ArrayBuffer,
    label = 'avatar.vrm',
  ): Promise<void> {
    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    const objectUrl = URL.createObjectURL(blob);
    try {
      await this.loadVrmFromUrl(objectUrl, label);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  private applyLoadedVrm(vrm: VRM | undefined, label: string): void {
    if (!vrm) {
      throw new Error('Le fichier ne contient pas de modèle VRM valide.');
    }

    if (this.disposed) {
      VRMUtils.deepDispose(vrm.scene);
      return;
    }

    this.clearCurrentAvatar();

    // Rotate VRM 0.x models to face the camera; VRM 1.0 already faces +Z
    const metaVersion = (vrm.meta as { metaVersion?: string } | undefined)
      ?.metaVersion;
    if (metaVersion === '0') {
      VRMUtils.rotateVRM0(vrm);
    }

    VRMUtils.removeUnnecessaryVertices(vrm.scene);
    vrm.scene.traverse((obj) => {
      obj.frustumCulled = false;
    });

    // Lower arms from T-pose into a relaxed standing pose (VRM normalized rig)
    const leftUpperArm = vrm.humanoid?.getNormalizedBoneNode('leftUpperArm');
    const rightUpperArm = vrm.humanoid?.getNormalizedBoneNode('rightUpperArm');
    const leftLowerArm = vrm.humanoid?.getNormalizedBoneNode('leftLowerArm');
    const rightLowerArm = vrm.humanoid?.getNormalizedBoneNode('rightLowerArm');
    if (leftUpperArm) {
      leftUpperArm.rotation.z = -1.2;
      leftUpperArm.rotation.x = 0.08;
    }
    if (rightUpperArm) {
      rightUpperArm.rotation.z = 1.2;
      rightUpperArm.rotation.x = 0.08;
    }
    if (leftLowerArm) leftLowerArm.rotation.z = -0.12;
    if (rightLowerArm) rightLowerArm.rotation.z = 0.12;

    const hips = vrm.humanoid?.getNormalizedBoneNode('hips');
    this.hipsBaseX = hips ? hips.position.x : 0;
    this.hipsBaseY = hips ? hips.position.y : 0;

    this.scene.add(vrm.scene);
    this.vrm = vrm;

    this.frameVrmHead(vrm);
    this.onStatusChange?.({ source: 'vrm', label });
  }

  private frameVrmHead(vrm: VRM): void {
    const head = vrm.humanoid?.getNormalizedBoneNode('head');
    if (head) {
      const worldPos = new THREE.Vector3();
      head.getWorldPosition(worldPos);
      this.camera.position.set(0, worldPos.y + 0.01, 1.54);
      this.camera.lookAt(0, worldPos.y - 0.09, 0);
    } else {
      this.camera.position.set(0, 1.42, 1.45);
      this.camera.lookAt(0, 1.34, 0);
    }
  }

  private handleResize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private handlePointerMove = (event: PointerEvent): void => {
    const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    this.pointerX = Math.max(-1, Math.min(1, nx));
    this.pointerY = Math.max(-1, Math.min(1, ny));
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (!this.disposed && this.rafId === null) {
      this.clock.getDelta(); // reset delta jump
      this.startLoop();
    }
  };

  private computeBlink(delta: number): number {
    if (this.blinkPhase < 0) {
      if (this.elapsed >= this.nextBlinkAt) {
        this.blinkPhase = 0;
      }
      return 0;
    }

    this.blinkPhase += delta * 6.5;
    if (this.blinkPhase >= Math.PI) {
      this.blinkPhase = -1;
      this.nextBlinkAt = this.elapsed + 2.8 + Math.random() * 3.4;
      return 0;
    }

    return Math.sin(this.blinkPhase);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed || document.hidden) {
        this.rafId = null;
        return;
      }

      const delta = Math.min(this.clock.getDelta(), 0.05);
      this.elapsed += delta;

      const targetVol = this.getVolume();
      const smoothing = targetVol > this.smoothVolume ? 0.42 : 0.22;
      this.smoothVolume = THREE.MathUtils.lerp(
        this.smoothVolume,
        targetVol,
        smoothing,
      );

      const blink = this.computeBlink(delta);

      if (this.vrm) {
        this.updateVrm(this.vrm, delta, blink);
      } else if (this.fallbackAvatar) {
        this.fallbackAvatar.update(
          this.elapsed,
          delta,
          this.state,
          this.smoothVolume,
          blink,
        );
      }

      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private updateVrm(vrm: VRM, delta: number, blink: number): void {
    const t = this.elapsed;
    const f = Math.min(1, delta * 5.0);
    const fSlow = Math.min(1, delta * 2.8);
    const vol = this.smoothVolume;

    const humanoid = vrm.humanoid;
    const hips = humanoid?.getNormalizedBoneNode('hips');
    const spine = humanoid?.getNormalizedBoneNode('spine');
    const chest = humanoid?.getNormalizedBoneNode('chest');
    const leftShoulder = humanoid?.getNormalizedBoneNode('leftShoulder');
    const rightShoulder = humanoid?.getNormalizedBoneNode('rightShoulder');
    const neck = humanoid?.getNormalizedBoneNode('neck');
    const head = humanoid?.getNormalizedBoneNode('head');
    const leftUpperArm = humanoid?.getNormalizedBoneNode('leftUpperArm');
    const rightUpperArm = humanoid?.getNormalizedBoneNode('rightUpperArm');
    const leftLowerArm = humanoid?.getNormalizedBoneNode('leftLowerArm');
    const rightLowerArm = humanoid?.getNormalizedBoneNode('rightLowerArm');
    const rightHand = humanoid?.getNormalizedBoneNode('rightHand');

    // 1. Update timers for active emotion & one-shot gesture
    if (this.emotion !== 'neutral' && this.elapsed >= this.emotionExpiresAt) {
      this.emotion = 'neutral';
    }

    let gestureName: Exclude<AvatarGesture, 'none'> | null = null;
    let gestureProgress = 0;
    let gestureWeight = 0;
    if (this.activeGesture) {
      this.gestureElapsed += delta;
      if (this.gestureElapsed >= this.gestureDuration) {
        this.activeGesture = null;
      } else {
        gestureName = this.activeGesture;
        gestureProgress = this.gestureElapsed / this.gestureDuration;
        // Smooth fade-in (15%) and fade-out (22%)
        const fadeIn = Math.min(1, gestureProgress / 0.15);
        const fadeOut = Math.min(1, (1 - gestureProgress) / 0.22);
        gestureWeight = Math.min(fadeIn, fadeOut);
      }
    }

    // 2. Organic breathing & gentle body weight shift
    const breathWave = Math.sin(t * 1.85);
    const swayWave = Math.sin(t * 0.62) * 0.7 + Math.sin(t * 0.27) * 0.3;

    let hipsSwayX = swayWave * 0.012;
    let hipsBounceY = 0;
    let hipsRotY = swayWave * 0.035;
    let hipsRotZ = swayWave * 0.015;
    let spineBaseX = 0;

    if (this.state === 'listening') {
      hipsSwayX = swayWave * 0.008;
      spineBaseX = 0.04; // slight attentive lean forward
    } else if (this.state === 'thinking') {
      hipsSwayX = swayWave * 0.018;
      hipsRotY = 0.06 + swayWave * 0.04;
      spineBaseX = -0.02;
    } else if (this.state === 'speaking') {
      hipsSwayX = swayWave * 0.016 + Math.sin(t * 2.3) * 0.005 * vol;
      hipsRotY = swayWave * 0.045;
      spineBaseX = 0.025 + vol * 0.025;
    }

    if (gestureName === 'cheer') {
      hipsBounceY =
        Math.abs(Math.sin(this.gestureElapsed * 8.2)) * 0.028 * gestureWeight;
    }

    if (hips) {
      hips.position.x = THREE.MathUtils.lerp(
        hips.position.x,
        this.hipsBaseX + hipsSwayX,
        fSlow,
      );
      hips.position.y = THREE.MathUtils.lerp(
        hips.position.y,
        this.hipsBaseY + hipsBounceY,
        Math.min(1, delta * 9),
      );
      hips.rotation.y = THREE.MathUtils.lerp(hips.rotation.y, hipsRotY, fSlow);
      hips.rotation.z = THREE.MathUtils.lerp(hips.rotation.z, hipsRotZ, fSlow);
    }

    if (spine) {
      spine.rotation.x = THREE.MathUtils.lerp(
        spine.rotation.x,
        spineBaseX + breathWave * 0.014,
        f,
      );
      spine.rotation.z = THREE.MathUtils.lerp(
        spine.rotation.z,
        -swayWave * 0.012,
        fSlow,
      );
    }

    if (chest) {
      chest.rotation.x = THREE.MathUtils.lerp(
        chest.rotation.x,
        breathWave * 0.022,
        f,
      );
      chest.rotation.y = THREE.MathUtils.lerp(
        chest.rotation.y,
        Math.sin(t * 0.48) * 0.02,
        fSlow,
      );
    }

    // Subtle shoulder rise/fall with breathing
    if (leftShoulder) {
      leftShoulder.rotation.z = breathWave * 0.02;
    }
    if (rightShoulder) {
      rightShoulder.rotation.z = -breathWave * 0.02;
    }

    // 2. Neck & head posture with pointer tracking + layered micro-motion
    const baseHeadX =
      this.pointerY * 0.055 +
      Math.sin(t * 0.72) * 0.022 +
      Math.sin(t * 1.41) * 0.008;
    const baseHeadY =
      this.pointerX * 0.095 +
      Math.sin(t * 0.43) * 0.045 +
      Math.sin(t * 0.97) * 0.015;
    const baseHeadZ = Math.sin(t * 0.51) * 0.024 + swayWave * 0.018;

    let headTargetX = baseHeadX;
    let headTargetY = baseHeadY;
    let headTargetZ = baseHeadZ;

    if (this.state === 'listening') {
      headTargetX -= 0.025;
      headTargetZ += 0.075;
    } else if (this.state === 'thinking') {
      headTargetX -= 0.1;
      headTargetY += 0.12 + Math.sin(t * 0.85) * 0.045;
      headTargetZ -= 0.05;
    } else if (this.state === 'speaking') {
      headTargetX += Math.sin(t * 4.4) * 0.048 * (0.35 + vol);
      headTargetY += Math.sin(t * 1.9) * 0.065;
      headTargetZ += Math.sin(t * 2.2) * 0.036;
    } else if (this.state === 'connecting') {
      headTargetY += Math.sin(t * 1.6) * 0.09;
      headTargetZ += Math.sin(t * 0.9) * 0.03;
    } else if (this.state === 'error') {
      headTargetX += 0.04;
      headTargetZ -= 0.06;
    }

    if (this.emotion === 'shy') {
      headTargetX += 0.08;
      headTargetY -= 0.1;
      headTargetZ += 0.09;
    } else if (this.emotion === 'surprised') {
      headTargetX -= 0.07;
    } else if (this.emotion === 'sad') {
      headTargetX += 0.1;
      headTargetZ -= 0.05;
    }

    if (gestureName === 'wave') {
      headTargetZ -= 0.085 * gestureWeight;
      headTargetY += Math.sin(this.gestureElapsed * 4.5) * 0.04 * gestureWeight;
    } else if (gestureName === 'nod') {
      headTargetX +=
        Math.sin(this.gestureElapsed * 11.5) * 0.16 * gestureWeight;
    } else if (gestureName === 'shake') {
      headTargetY +=
        Math.sin(this.gestureElapsed * 11.5) * 0.22 * gestureWeight;
    } else if (gestureName === 'cheer') {
      headTargetX -= 0.06 * gestureWeight;
    } else if (gestureName === 'think') {
      headTargetX -= 0.1 * gestureWeight;
      headTargetY += 0.14 * gestureWeight;
      headTargetZ -= 0.06 * gestureWeight;
    } else if (gestureName === 'motivated') {
      // Confident energetic double nod while showing both fists forward
      headTargetX += Math.sin(this.gestureElapsed * 9.5) * 0.15 * gestureWeight;
    }

    const headSpeed = gestureName ? Math.min(1, delta * 9) : f;
    if (neck) {
      neck.rotation.x = THREE.MathUtils.lerp(neck.rotation.x, headTargetX * 0.35, headSpeed);
      neck.rotation.y = THREE.MathUtils.lerp(neck.rotation.y, headTargetY * 0.35, headSpeed);
      neck.rotation.z = THREE.MathUtils.lerp(neck.rotation.z, headTargetZ * 0.28, headSpeed);
    }

    if (head) {
      head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, headTargetX * 0.72, headSpeed);
      head.rotation.y = THREE.MathUtils.lerp(head.rotation.y, headTargetY * 0.72, headSpeed);
      head.rotation.z = THREE.MathUtils.lerp(head.rotation.z, headTargetZ * 0.75, headSpeed);
    }

    // 3. Relaxed arm posture + subtle procedural gestures by state
    // (In VRM normalized rig, leftUpperArm.z negative lowers arm, rightUpperArm.z positive lowers arm)
    let lUpperZ = -1.2 + breathWave * 0.028;
    let lUpperX = 0.08 + Math.sin(t * 0.75) * 0.022;
    let lLowerZ = -0.14 - breathWave * 0.02;
    let lLowerY = 0;

    let rUpperZ = 1.2 - breathWave * 0.028;
    let rUpperX = 0.08 + Math.sin(t * 0.75 + 1.2) * 0.022;
    let rUpperY = 0;
    let rLowerZ = 0.14 + breathWave * 0.02;
    let rLowerY = 0;
    let rHandZ = 0;
    let rHandX = 0;

    if (this.state === 'listening') {
      lUpperZ = -1.23 + breathWave * 0.02;
      rUpperZ = 1.23 - breathWave * 0.02;
      lUpperX = 0.14;
      rUpperX = 0.14;
      lLowerZ = -0.22;
      rLowerZ = 0.22;
    } else if (this.state === 'thinking') {
      // Gentle right-arm contemplative posture
      lUpperZ = -1.24;
      lUpperX = 0.12;
      lLowerZ = -0.22;
      rUpperZ = 1.02 + Math.sin(t * 0.9) * 0.025;
      rUpperX = 0.42 + Math.sin(t * 0.7) * 0.025;
      rLowerZ = 0.65;
      rLowerY = -0.35;
    } else if (this.state === 'speaking') {
      const gesture = Math.sin(t * 2.8) * (0.04 + vol * 0.09);
      const gestureAlt = Math.sin(t * 2.2 + 1.6) * (0.03 + vol * 0.075);
      lUpperZ = -1.12 + gesture * 0.6;
      lUpperX = 0.16 + Math.abs(gesture) * 0.7;
      lLowerZ = -0.28 - vol * 0.18;
      lLowerY = 0.18 * vol;

      rUpperZ = 1.12 - gestureAlt * 0.6;
      rUpperX = 0.16 + Math.abs(gestureAlt) * 0.7;
      rLowerZ = 0.28 + vol * 0.18;
      rLowerY = -0.18 * vol;
    }

    // One-shot emotional gestures override relaxed arm targets smoothly
    let fistCurl = 0.08; // slight natural finger relaxation when idle

    if (gestureName === 'cheer') {
      const pump = Math.sin(this.gestureElapsed * 9.5) * 0.16;
      lUpperZ = THREE.MathUtils.lerp(lUpperZ, 0.62 + pump, gestureWeight);
      lUpperX = THREE.MathUtils.lerp(lUpperX, 0.14, gestureWeight);
      lLowerZ = THREE.MathUtils.lerp(lLowerZ, 0.32, gestureWeight);
      rUpperZ = THREE.MathUtils.lerp(rUpperZ, -0.62 - pump, gestureWeight);
      rUpperX = THREE.MathUtils.lerp(rUpperX, 0.14, gestureWeight);
      rLowerZ = THREE.MathUtils.lerp(rLowerZ, -0.32, gestureWeight);
    } else if (gestureName === 'think') {
      rUpperZ = THREE.MathUtils.lerp(rUpperZ, 0.98, gestureWeight);
      rUpperX = THREE.MathUtils.lerp(rUpperX, 0.44, gestureWeight);
      rLowerZ = THREE.MathUtils.lerp(rLowerZ, 0.72, gestureWeight);
      rLowerY = THREE.MathUtils.lerp(rLowerY, -0.38, gestureWeight);
    } else if (gestureName === 'motivated') {
      // Determined pose: both fists pulled forward near chest with a small energetic pump
      const pump = Math.sin(this.gestureElapsed * 9.5) * 0.08;
      lUpperZ = THREE.MathUtils.lerp(lUpperZ, -0.78 + pump, gestureWeight);
      lUpperX = THREE.MathUtils.lerp(lUpperX, 0.85, gestureWeight);
      lLowerZ = THREE.MathUtils.lerp(lLowerZ, -0.15, gestureWeight);
      lLowerY = THREE.MathUtils.lerp(lLowerY, 1.25, gestureWeight);

      rUpperZ = THREE.MathUtils.lerp(rUpperZ, 0.78 - pump, gestureWeight);
      rUpperX = THREE.MathUtils.lerp(rUpperX, 0.85, gestureWeight);
      rLowerZ = THREE.MathUtils.lerp(rLowerZ, 0.15, gestureWeight);
      rLowerY = THREE.MathUtils.lerp(rLowerY, -1.25, gestureWeight);

      fistCurl = THREE.MathUtils.lerp(0.08, 1.0, gestureWeight);
    }

    const armSpeed = gestureName ? Math.min(1, delta * 8.5) : fSlow;
    if (leftUpperArm) {
      leftUpperArm.rotation.z = THREE.MathUtils.lerp(leftUpperArm.rotation.z, lUpperZ, armSpeed);
      leftUpperArm.rotation.x = THREE.MathUtils.lerp(leftUpperArm.rotation.x, lUpperX, armSpeed);
    }
    if (leftLowerArm) {
      leftLowerArm.rotation.z = THREE.MathUtils.lerp(leftLowerArm.rotation.z, lLowerZ, armSpeed);
      leftLowerArm.rotation.y = THREE.MathUtils.lerp(leftLowerArm.rotation.y, lLowerY, armSpeed);
    }

    if (gestureName === 'wave' && rightUpperArm && rightLowerArm) {
      // Natural coordinated wave chain (shoulder -> upper arm -> elbow/forearm -> hand)
      // swinging gently from outside (-X) toward inside (+X) with follow-through phase lag.
      const phase = this.gestureElapsed * 6.8;
      // Oscillate slightly biased from outside (-0.30) toward inside (+0.18)
      const swing = Math.sin(phase);
      const handSwing = Math.sin(phase - 0.55); // subtle wrist follow-through

      // 0) Subtle shoulder lift to accompany the arm
      if (rightShoulder) {
        rightShoulder.rotation.z = THREE.MathUtils.lerp(
          rightShoulder.rotation.z,
          (-0.07 + swing * 0.025) * gestureWeight,
          Math.min(1, delta * 7.5),
        );
      }

      // 1) Upper arm stays relaxed near the torso and gently accompanies the wave
      const qLowerSide = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        1.14 - swing * 0.09,
      );
      const qElbowForward = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        -0.5 - Math.cos(phase) * 0.05,
      );
      const qUpperWorld = qElbowForward.multiply(qLowerSide);

      // 2) Forearm swings from outside (-X) toward inside (+X) with a slight elbow roll
      const waveAngle = -0.1 + swing * 0.24;
      const qWaveSway = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        waveAngle,
      );
      const elbowTwist = Math.sin(phase - 0.25) * 0.14;
      const forearmDir = new THREE.Vector3(
        -0.16 + swing * 0.06,
        0.95,
        0.26,
      ).normalize();
      const xAxis = forearmDir.clone().negate(); // rest -X points along right forearm
      const palmDir = new THREE.Vector3(
        elbowTwist * 0.6,
        0,
        1,
      )
        .addScaledVector(forearmDir, -forearmDir.z)
        .normalize();
      const yAxis = palmDir.clone().negate(); // rest -Y is palm normal
      const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
      const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
      const qLowerWorld = new THREE.Quaternion()
        .setFromRotationMatrix(basis)
        .premultiply(qWaveSway);
      const qLowerLocal = qUpperWorld.clone().invert().multiply(qLowerWorld);

      const qSpeed = Math.min(1, delta * 8.5 * gestureWeight + 0.04);
      rightUpperArm.quaternion.slerp(qUpperWorld, qSpeed);
      rightLowerArm.quaternion.slerp(qLowerLocal, qSpeed);

      // 3) Hand waves parallel to the screen around its local Y axis (palm normal)
      //    with a natural slight lag behind the forearm.
      if (rightHand) {
        const qHandWave = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          handSwing * 0.3,
        );
        rightHand.quaternion.slerp(qHandWave, qSpeed);
      }
      fistCurl = THREE.MathUtils.lerp(0.08, 0.0, gestureWeight);
    } else {
      if (rightUpperArm) {
        rightUpperArm.rotation.z = THREE.MathUtils.lerp(rightUpperArm.rotation.z, rUpperZ, armSpeed);
        rightUpperArm.rotation.x = THREE.MathUtils.lerp(rightUpperArm.rotation.x, rUpperX, armSpeed);
        rightUpperArm.rotation.y = THREE.MathUtils.lerp(rightUpperArm.rotation.y, rUpperY, armSpeed);
      }
      if (rightLowerArm) {
        rightLowerArm.rotation.z = THREE.MathUtils.lerp(rightLowerArm.rotation.z, rLowerZ, armSpeed);
        rightLowerArm.rotation.y = THREE.MathUtils.lerp(rightLowerArm.rotation.y, rLowerY, armSpeed);
      }
      if (rightHand) {
        rightHand.rotation.z = THREE.MathUtils.lerp(rightHand.rotation.z, rHandZ, armSpeed);
        rightHand.rotation.x = THREE.MathUtils.lerp(rightHand.rotation.x, rHandX, armSpeed);
        rightHand.rotation.y = THREE.MathUtils.lerp(rightHand.rotation.y, 0, armSpeed);
      }
    }

    this.applyFingerCurl(vrm, fistCurl, armSpeed);

    // 4. Facial expressions: blink + lip-sync (aa / oh) + active emotions
    // Keep eye expressions clean: never stack full blink on top of happy/relaxed crescents (^_^),
    // otherwise VRoid/VRM models double-close the eyelids and look menacing.
    const targets = {
      happy:
        this.emotion === 'happy'
          ? 0.95
          : this.emotion === 'shy'
            ? 0.45
            : this.state === 'speaking'
              ? 0.16
              : this.state === 'idle'
                ? 0.08
                : 0,
      sad: this.emotion === 'sad' ? 0.85 : 0,
      surprised: this.emotion === 'surprised' ? 0.9 : 0,
      angry: this.emotion === 'angry' ? 0.82 : 0,
      relaxed: this.emotion === 'relaxed' ? 0.85 : 0,
    };

    const expSpeed = Math.min(1, delta * 6.5);
    const exp = vrm.expressionManager;
    if (exp) {
      this.smoothEmotions.happy = THREE.MathUtils.lerp(
        this.smoothEmotions.happy,
        Math.max(0, targets.happy - vol * 0.2),
        expSpeed,
      );
      this.smoothEmotions.sad = THREE.MathUtils.lerp(
        this.smoothEmotions.sad,
        targets.sad,
        expSpeed,
      );
      this.smoothEmotions.surprised = THREE.MathUtils.lerp(
        this.smoothEmotions.surprised,
        Math.max(0, targets.surprised - vol * 0.3),
        expSpeed,
      );
      this.smoothEmotions.angry = THREE.MathUtils.lerp(
        this.smoothEmotions.angry,
        targets.angry,
        expSpeed,
      );
      this.smoothEmotions.relaxed = THREE.MathUtils.lerp(
        this.smoothEmotions.relaxed,
        targets.relaxed,
        expSpeed,
      );

      const eyeOverrideStrength = Math.max(
        this.smoothEmotions.happy,
        this.smoothEmotions.relaxed,
        this.smoothEmotions.surprised * 0.8,
        this.smoothEmotions.sad * 0.5,
      );
      const effectiveBlink =
        blink * Math.max(0, 1 - eyeOverrideStrength * 1.35);

      exp.setValue('blink', effectiveBlink);
      const aa = Math.min(1, vol * 1.1);
      const oh = Math.min(
        0.45,
        vol * 0.35 * (0.5 + 0.5 * Math.sin(t * 7.2)),
      );
      exp.setValue('aa', aa);
      exp.setValue('oh', oh);
      exp.setValue('happy', this.smoothEmotions.happy);
      exp.setValue('sad', this.smoothEmotions.sad);
      exp.setValue('surprised', this.smoothEmotions.surprised);
      exp.setValue('angry', this.smoothEmotions.angry);
      exp.setValue('relaxed', this.smoothEmotions.relaxed);
    }

    vrm.update(delta);
  }

  private applyFingerCurl(vrm: VRM, curl: number, speed: number): void {
    const humanoid = vrm.humanoid;
    if (!humanoid) return;

    const fingers = ['Index', 'Middle', 'Ring', 'Little'] as const;
    const segments = [
      { suffix: 'Proximal', angle: 1.2 },
      { suffix: 'Intermediate', angle: 1.45 },
      { suffix: 'Distal', angle: 1.0 },
    ] as const;

    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? -1 : 1;
      for (const finger of fingers) {
        for (const seg of segments) {
          const boneName = `${side}${finger}${seg.suffix}` as Parameters<
            typeof humanoid.getNormalizedBoneNode
          >[0];
          const node = humanoid.getNormalizedBoneNode(boneName);
          if (node) {
            node.rotation.z = THREE.MathUtils.lerp(
              node.rotation.z,
              sign * seg.angle * curl,
              speed,
            );
          }
        }
      }
      const thumbProx = humanoid.getNormalizedBoneNode(
        side === 'left' ? 'leftThumbProximal' : 'rightThumbProximal',
      );
      if (thumbProx) {
        thumbProx.rotation.y = THREE.MathUtils.lerp(
          thumbProx.rotation.y,
          -sign * 0.45 * curl,
          speed,
        );
      }
      const thumbDist = humanoid.getNormalizedBoneNode(
        side === 'left' ? 'leftThumbDistal' : 'rightThumbDistal',
      );
      if (thumbDist) {
        thumbDist.rotation.y = THREE.MathUtils.lerp(
          thumbDist.rotation.y,
          -sign * 0.5 * curl,
          speed,
        );
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    window.removeEventListener('pointermove', this.handlePointerMove);
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange,
    );
    this.clearCurrentAvatar();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
