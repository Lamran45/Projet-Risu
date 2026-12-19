import * as THREE from 'three';
import type { AssistantState } from '../types/assistant';

const STATE_ACCENT_COLORS: Record<AssistantState, number> = {
  idle: 0x5eead4,
  connecting: 0x60a5fa,
  listening: 0x38bdf8,
  thinking: 0xa78bfa,
  speaking: 0x34d399,
  error: 0xf87171,
};

export interface FallbackAvatarHandle {
  group: THREE.Group;
  update(
    elapsed: number,
    delta: number,
    state: AssistantState,
    mouthOpen: number,
    blinkValue: number,
  ): void;
  dispose(): void;
}

/**
 * Lightweight stylized 3D companion avatar shown when no .vrm model is loaded.
 * Supports breathing, auto-blink, state-colored halo, head posture, and lip-sync mouth.
 */
export function createFallbackAvatar(): FallbackAvatarHandle {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.25,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.32,
    metalness: 0.08,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.18,
    metalness: 0.55,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.15,
    roughness: 0.2,
  });
  const mouthMat = new THREE.MeshStandardMaterial({
    color: 0x5eead4,
    emissive: 0x2dd4bf,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: STATE_ACCENT_COLORS.idle,
    emissive: STATE_ACCENT_COLORS.idle,
    emissiveIntensity: 0.75,
    roughness: 0.3,
    metalness: 0.2,
  });

  // Bust / torso
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.26, 0.32, 12, 20),
    bodyMat,
  );
  torso.position.set(0, 0.88, 0);
  group.add(torso);

  // Collar glow ring
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.016, 10, 32),
    accentMat,
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.16, 0);
  group.add(collar);

  // Head pivot
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.42, 0);
  group.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 32, 24), headMat);
  head.scale.set(1, 0.94, 0.95);
  headGroup.add(head);

  // Face visor
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.215, 28, 20, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.3, Math.PI * 0.38),
    visorMat,
  );
  visor.position.set(0, 0.01, 0.055);
  visor.rotation.y = Math.PI * 0.5;
  headGroup.add(visor);

  // Ears / headphones
  const earGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.055, 24);
  const leftEar = new THREE.Mesh(earGeo, bodyMat);
  leftEar.rotation.z = Math.PI / 2;
  leftEar.position.set(-0.255, 0.01, 0);
  headGroup.add(leftEar);

  const rightEar = new THREE.Mesh(earGeo, bodyMat);
  rightEar.rotation.z = Math.PI / 2;
  rightEar.position.set(0.255, 0.01, 0);
  headGroup.add(rightEar);

  const earRingGeo = new THREE.TorusGeometry(0.058, 0.011, 8, 24);
  const leftRing = new THREE.Mesh(earRingGeo, accentMat);
  leftRing.rotation.y = Math.PI / 2;
  leftRing.position.set(-0.285, 0.01, 0);
  headGroup.add(leftRing);

  const rightRing = new THREE.Mesh(earRingGeo, accentMat);
  rightRing.rotation.y = Math.PI / 2;
  rightRing.position.set(0.285, 0.01, 0);
  headGroup.add(rightRing);

  // Eyes
  const eyeGeo = new THREE.CapsuleGeometry(0.024, 0.036, 8, 12);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.085, 0.03, 0.228);
  headGroup.add(leftEye);

  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.085, 0.03, 0.228);
  headGroup.add(rightEye);

  // Mouth (animated on lip-sync)
  const mouth = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.018, 0.06, 6, 12),
    mouthMat,
  );
  mouth.rotation.z = Math.PI / 2;
  mouth.position.set(0, -0.055, 0.226);
  headGroup.add(mouth);

  // Floating halo behind head
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.39, 0.008, 8, 64),
    accentMat,
  );
  halo.position.set(0, 1.43, -0.22);
  group.add(halo);

  const targetColor = new THREE.Color(STATE_ACCENT_COLORS.idle);

  return {
    group,
    update(elapsed, delta, state, mouthOpen, blinkValue) {
      targetColor.setHex(STATE_ACCENT_COLORS[state]);
      accentMat.color.lerp(targetColor, Math.min(1, delta * 6));
      accentMat.emissive.lerp(targetColor, Math.min(1, delta * 6));
      eyeMat.emissive.lerp(targetColor, Math.min(1, delta * 6));
      mouthMat.emissive.lerp(targetColor, Math.min(1, delta * 6));

      // Subtle breathing
      const breath = Math.sin(elapsed * 2.0) * 0.012;
      torso.position.y = 0.88 + breath;
      collar.position.y = 1.16 + breath;
      headGroup.position.y = 1.42 + breath * 1.3;

      // Head posture by state
      let targetRotX = Math.sin(elapsed * 0.7) * 0.03;
      let targetRotY = Math.sin(elapsed * 0.45) * 0.06;
      let targetRotZ = Math.sin(elapsed * 0.55) * 0.025;

      if (state === 'listening') {
        targetRotX = -0.03;
        targetRotZ = 0.075 + Math.sin(elapsed * 1.4) * 0.02;
      } else if (state === 'thinking') {
        targetRotX = -0.11 + Math.sin(elapsed * 1.1) * 0.03;
        targetRotY = 0.14 + Math.sin(elapsed * 0.8) * 0.06;
        targetRotZ = -0.05;
      } else if (state === 'speaking') {
        targetRotX = Math.sin(elapsed * 4.5) * 0.045 * (0.4 + mouthOpen);
        targetRotY = Math.sin(elapsed * 1.9) * 0.08;
        targetRotZ = Math.sin(elapsed * 2.3) * 0.04;
      } else if (state === 'connecting') {
        targetRotY = Math.sin(elapsed * 1.8) * 0.12;
      }

      const lerpFactor = Math.min(1, delta * 5.5);
      headGroup.rotation.x = THREE.MathUtils.lerp(
        headGroup.rotation.x,
        targetRotX,
        lerpFactor,
      );
      headGroup.rotation.y = THREE.MathUtils.lerp(
        headGroup.rotation.y,
        targetRotY,
        lerpFactor,
      );
      headGroup.rotation.z = THREE.MathUtils.lerp(
        headGroup.rotation.z,
        targetRotZ,
        lerpFactor,
      );

      // Blink eyes
      const eyeScaleY = Math.max(0.08, 1 - blinkValue);
      leftEye.scale.y = eyeScaleY;
      rightEye.scale.y = eyeScaleY;

      // Lip-sync mouth
      const openScale = 0.55 + mouthOpen * 2.35;
      mouth.scale.set(openScale, 1 + mouthOpen * 0.25, 1);

      // Halo subtle rotation / pulse
      halo.rotation.z = elapsed * (state === 'thinking' ? 0.9 : 0.2);
      const haloScale =
        1 +
        (state === 'speaking'
          ? mouthOpen * 0.08
          : state === 'listening'
            ? Math.sin(elapsed * 4) * 0.025
            : Math.sin(elapsed * 1.6) * 0.012);
      halo.scale.setScalar(haloScale);
    },
    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      bodyMat.dispose();
      headMat.dispose();
      visorMat.dispose();
      eyeMat.dispose();
      mouthMat.dispose();
      accentMat.dispose();
    },
  };
}
