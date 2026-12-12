import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { VoiceOrbPhase } from '../context/VoiceContext';

interface Voice3DOrbProps {
  volume: number;
  volumeRef?: React.MutableRefObject<number>;
  isConnected: boolean;
  orbPhase?: VoiceOrbPhase;
  status?: string;
  size?: 'full' | 'mini';
  onClick?: () => void;
  className?: string;
}

// Safe Software WebGL probe that NEVER calls loseContext()
let _cachedIsSoftwareGl: boolean | null = null;
const detectSoftwareGl = (): boolean => {
  if (_cachedIsSoftwareGl !== null) return _cachedIsSoftwareGl;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      _cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    _cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return _cachedIsSoftwareGl;
  } catch {
    _cachedIsSoftwareGl = true;
    return true;
  }
};

export const Voice3DOrb = React.memo<Voice3DOrbProps>(({
  volume,
  volumeRef: externalVolumeRef,
  isConnected,
  orbPhase = 'listening',
  size = 'full',
  onClick,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hasWebGlError, setHasWebGlError] = useState(size === 'mini');
  const localVolumeRef = useRef(volume);
  const isConnectedRef = useRef(isConnected);
  const orbPhaseRef = useRef<VoiceOrbPhase>(orbPhase);
  const squishRef = useRef(0);
  const isHoveredRef = useRef(false);
  const pointerPosRef = useRef({ x: 0, y: 0, targetX: 0, targetY: 0 });
  const onClickRef = useRef(onClick);
  const fallbackCoreRef = useRef<HTMLDivElement | null>(null);
  const fallbackGlowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onClickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    localVolumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    isConnectedRef.current = isConnected;
  }, [isConnected]);

  useEffect(() => {
    orbPhaseRef.current = orbPhase;
  }, [orbPhase]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || hasWebGlError || size === 'mini') return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer | null = null;
    let animId: number = 0;
    let isDisposed = false;

    let scene: THREE.Scene | null = null;
    let camera: THREE.PerspectiveCamera | null = null;
    let jellyGeom: THREE.SphereGeometry | null = null;
    let jellyMat: THREE.MeshPhysicalMaterial | null = null;
    let nucleusGeom: THREE.SphereGeometry | null = null;
    let nucleusMat: THREE.MeshStandardMaterial | null = null;
    let particleGeom: THREE.BufferGeometry | null = null;
    let particleMat: THREE.PointsMaterial | null = null;
    const acousticRings: Array<{
      line: THREE.Line;
      geom: THREE.BufferGeometry;
      radius: number;
      speed: number;
      tiltX: number;
      tiltZ: number;
      phase: number;
      baseOpacity: number;
      baseColor: THREE.Color;
    }> = [];
    let onContextLost: ((e: Event) => void) | null = null;
    let onContextRestored: (() => void) | null = null;

    try {
      const isSoftwareGl = detectSoftwareGl();
      const width = container.clientWidth || 360;
      const height = container.clientHeight || 360;

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 50);
      camera.position.set(0, 0, 4.6);

      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });

      onContextLost = (e: Event) => {
        e.preventDefault();
        setHasWebGlError(true);
      };
      onContextRestored = () => {
        setHasWebGlError(false);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

      renderer.setSize(width, height);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;

      container.appendChild(renderer.domElement);

      // Calibrated Aurora Rainbow Three-Point Studio Lighting (Cyan · Violet · Rose · Gold)
      const ambientLight = new THREE.AmbientLight(0xe0e7ff, 0.9);
      scene.add(ambientLight);

      const cyanKeyLight = new THREE.DirectionalLight(0x22d3ee, 1.9);
      cyanKeyLight.position.set(3.2, 3.4, 3.8);
      scene.add(cyanKeyLight);

      const violetFillLight = new THREE.DirectionalLight(0x8b5cf6, 2.0);
      violetFillLight.position.set(-3.4, -1.8, 2.8);
      scene.add(violetFillLight);

      const roseRimLight = new THREE.PointLight(0xfb7185, 2.2, 9);
      roseRimLight.position.set(1.8, -2.8, -1.4);
      scene.add(roseRimLight);

      const goldRimLight = new THREE.PointLight(0xfbbf24, 1.9, 9);
      goldRimLight.position.set(-2.2, 2.6, -1.6);
      scene.add(goldRimLight);

      const heartPoint = new THREE.PointLight(0xa855f7, 2.4, 6);
      heartPoint.position.set(0, 0, 0);
      scene.add(heartPoint);

      const masterGroup = new THREE.Group();
      scene.add(masterGroup);

      const segments = isSoftwareGl ? 36 : 64;
      jellyGeom = new THREE.SphereGeometry(1.22, segments, segments);
      const positionAttr = jellyGeom.attributes.position;
      const origPositions = new Float32Array(positionAttr.array);
      const vertexCount = positionAttr.count;
      const colorArray = new Float32Array(vertexCount * 3);
      jellyGeom.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));

      jellyMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        color: 0xffffff,
        emissive: 0x7c3aed,
        emissiveIntensity: 0.28,
        roughness: 0.08,
        metalness: 0.05,
        transmission: isSoftwareGl ? 0 : 0.68,
        thickness: 1.65,
        ior: 1.45,
        iridescence: isSoftwareGl ? 0 : 1.0,
        iridescenceIOR: 1.38,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        sheen: 1.0,
        sheenColor: 0x22d3ee,
        sheenRoughness: 0.16,
        transparent: true,
        opacity: isSoftwareGl ? 0.92 : 0.96,
        reflectivity: 0.94,
      });

      const jellyMesh = new THREE.Mesh(jellyGeom, jellyMat);
      masterGroup.add(jellyMesh);

      nucleusGeom = new THREE.SphereGeometry(0.54, 28, 28);
      nucleusMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfb7185,
        emissiveIntensity: 0.95,
        roughness: 0.16,
        metalness: 0.08,
        transparent: true,
        opacity: 0.9,
      });
      const nucleusMesh = new THREE.Mesh(nucleusGeom, nucleusMat);
      masterGroup.add(nucleusMesh);

      const ringCount = 4;
      const ringSegments = 100;
      const ringColors = [0x22d3ee, 0x8b5cf6, 0xfb7185, 0xfbbf24];

      for (let r = 0; r < ringCount; r++) {
        const ringGeom = new THREE.BufferGeometry();
        const ringPositions = new Float32Array((ringSegments + 1) * 3);
        ringGeom.setAttribute('position', new THREE.BufferAttribute(ringPositions, 3));

        const baseOpacity = 0.68 - r * 0.1;
        const ringMat = new THREE.LineBasicMaterial({
          color: ringColors[r % ringColors.length],
          transparent: true,
          opacity: baseOpacity,
        });

        const line = new THREE.Line(ringGeom, ringMat);
        masterGroup.add(line);

        acousticRings.push({
          line,
          geom: ringGeom,
          radius: 1.48 + r * 0.24,
          speed: 1.4 + r * 0.42,
          tiltX: r * 0.42 - 0.65,
          tiltZ: r * 0.34 - 0.48,
          phase: r * 1.55,
          baseOpacity,
          baseColor: new THREE.Color(ringColors[r % ringColors.length]),
        });
      }

      const particleCount = isSoftwareGl ? 32 : 76;
      particleGeom = new THREE.BufferGeometry();
      const particlePositions = new Float32Array(particleCount * 3);
      const particleColors = new Float32Array(particleCount * 3);
      const particleSpeeds = new Float32Array(particleCount);
      const particleRadii = new Float32Array(particleCount);
      const particleAngles = new Float32Array(particleCount);
      const auroraSwatches = [
        new THREE.Color(0x22d3ee), // Cyan
        new THREE.Color(0x8b5cf6), // Violet
        new THREE.Color(0xfb7185), // Rose
        new THREE.Color(0xfbbf24), // Gold
      ];

      for (let p = 0; p < particleCount; p++) {
        const rad = 1.38 + Math.random() * 0.88;
        const angle = Math.random() * Math.PI * 2;
        const y = (Math.random() - 0.5) * 1.75;
        particlePositions[p * 3] = Math.cos(angle) * rad;
        particlePositions[p * 3 + 1] = y;
        particlePositions[p * 3 + 2] = Math.sin(angle) * rad;
        const swatch = auroraSwatches[p % auroraSwatches.length];
        particleColors[p * 3] = swatch.r;
        particleColors[p * 3 + 1] = swatch.g;
        particleColors[p * 3 + 2] = swatch.b;
        particleRadii[p] = rad;
        particleAngles[p] = angle;
        particleSpeeds[p] = 0.3 + Math.random() * 0.7;
      }

      particleGeom.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
      particleGeom.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));

      particleMat = new THREE.PointsMaterial({
        size: 0.048,
        vertexColors: true,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
      });

      const particles = new THREE.Points(particleGeom, particleMat);
      masterGroup.add(particles);

      const handlePointerDown = () => {
        squishRef.current = 0.32;
      };
      const handlePointerEnter = () => {
        isHoveredRef.current = true;
      };
      const handlePointerLeave = () => {
        isHoveredRef.current = false;
        pointerPosRef.current.targetX = 0;
        pointerPosRef.current.targetY = 0;
      };
      const handlePointerMove = (e: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        pointerPosRef.current.targetX = nx * 0.35;
        pointerPosRef.current.targetY = ny * 0.35;
      };

      container.addEventListener('pointerdown', handlePointerDown);
      container.addEventListener('pointerenter', handlePointerEnter);
      container.addEventListener('pointerleave', handlePointerLeave);
      container.addEventListener('pointermove', handlePointerMove);

      const clock = new THREE.Clock();
      let smoothedVol = 0;
      let activeBlend = 0;

      // Calm Aurora Rainbow Jelly Palette shared across listening and speaking (Cyan · Violet · Rose · Gold)
      const colCyan = new THREE.Color(0x22d3ee);
      const colViolet = new THREE.Color(0x8b5cf6);
      const colRose = new THREE.Color(0xfb7185);
      const colGold = new THREE.Color(0xfbbf24);

      const tempColA = new THREE.Color();
      const tempColB = new THREE.Color();
      const tempFinal = new THREE.Color();
      const calmEmissive = new THREE.Color(0x6d28d9);
      const activeEmissive = new THREE.Color(0x06b6d4);
      const baseHeartColor = new THREE.Color(0xa855f7);
      const sheenCalm = new THREE.Color(0x22d3ee);

      const renderSingleFrame = () => {
        if (isDisposed || !renderer || !scene || !camera || !jellyGeom || !jellyMat || !nucleusMesh || !nucleusMat) return;
        const time = prefersReducedMotion ? 0 : clock.getElapsedTime();
        const phase = orbPhaseRef.current;

        const liveVol = externalVolumeRef ? externalVolumeRef.current : localVolumeRef.current;
        const targetVol = isConnectedRef.current ? Math.min(liveVol, 1) : 0;
        smoothedVol += (targetVol - smoothedVol) * 0.22;

        const targetActive =
          phase === 'thinking'
            ? 0.56 + 0.16 * Math.sin(time * 3.2)
            : phase === 'confirming'
            ? 0.72
            : Math.min(0.45, smoothedVol * 0.7);

        activeBlend += (targetActive - activeBlend) * 0.14;

        pointerPosRef.current.x += (pointerPosRef.current.targetX - pointerPosRef.current.x) * 0.08;
        pointerPosRef.current.y += (pointerPosRef.current.targetY - pointerPosRef.current.y) * 0.08;

        squishRef.current *= 0.92;
        const currentSquish = prefersReducedMotion ? 0 : squishRef.current * Math.sin(time * 18);

        jellyMat.emissive.lerpColors(calmEmissive, activeEmissive, activeBlend);
        jellyMat.emissiveIntensity = 0.24 + activeBlend * 0.26 + smoothedVol * 0.36;
        jellyMat.sheenColor.copy(sheenCalm);

        heartPoint.color.copy(baseHeartColor);
        heartPoint.intensity = 2.4 + smoothedVol * 0.75;
        roseRimLight.intensity = 2.2 + smoothedVol * 0.4;
        goldRimLight.intensity = 1.9 + smoothedVol * 0.35;

        const pos = jellyGeom.attributes.position;
        const arr = pos.array as Float32Array;
        const colAttr = jellyGeom.attributes.color;
        const cArr = colAttr.array as Float32Array;

        // Keep speaking identical to calm listening motion & cadence; volume gently pulses radius & shimmer
        const phaseBoost = phase === 'thinking' ? 0.12 : 0.07;
        const rippleStrength = prefersReducedMotion
          ? 0
          : phaseBoost + smoothedVol * 0.34 + (isHoveredRef.current ? 0.03 : 0);
        const speedMult = phase === 'thinking' ? 1.28 : 1.0;
        const breath = prefersReducedMotion
          ? 1.0
          : 1.0 + Math.sin(time * 2.4 * speedMult) * 0.036 + smoothedVol * 0.15;

        for (let i = 0; i < vertexCount; i++) {
          const ox = origPositions[i * 3];
          const oy = origPositions[i * 3 + 1];
          const oz = origPositions[i * 3 + 2];

          const harmonic1 = Math.sin(ox * 2.6 + oy * 2.2 + time * 3.2 * speedMult);
          const harmonic2 = Math.cos(oz * 2.8 - oy * 3.1 + time * 2.7 * speedMult);
          const harmonic3 = Math.sin((ox + oz) * 3.2 + time * 4.0 * speedMult);
          const harmonic4 = Math.cos((oy + ox) * 4.0 - time * 2.0 * speedMult) * 0.5;

          const fluidDisplacement =
            1.0 + (harmonic1 * 0.4 + harmonic2 * 0.3 + harmonic3 * 0.2 + harmonic4 * 0.1) * rippleStrength;

          const squishX = 1 + currentSquish;
          const squishY = 1 - currentSquish * 0.85;

          arr[i * 3] = ox * breath * fluidDisplacement * squishX;
          arr[i * 3 + 1] = oy * breath * fluidDisplacement * squishY;
          arr[i * 3 + 2] = oz * breath * fluidDisplacement;

          // Aurora Rainbow Jelly vertex color dispersion (Cyan <-> Violet <-> Rose <-> Gold)
          const u = Math.max(0, Math.min(1, 0.5 + 0.5 * Math.sin(ox * 1.4 + time * 0.85 * speedMult + harmonic1 * 0.45)));
          const v = Math.max(0, Math.min(1, 0.5 + 0.5 * Math.cos(oy * 1.5 - oz * 1.2 + time * 0.72 * speedMult)));
          tempColA.lerpColors(colCyan, colViolet, u);
          tempColB.lerpColors(colRose, colGold, u);
          tempFinal.lerpColors(tempColA, tempColB, v);

          cArr[i * 3] = tempFinal.r;
          cArr[i * 3 + 1] = tempFinal.g;
          cArr[i * 3 + 2] = tempFinal.b;
        }

        pos.needsUpdate = true;
        colAttr.needsUpdate = true;
        if (!isSoftwareGl) {
          jellyGeom.computeVertexNormals();
        }

        const nucleusScale = 0.86 + Math.sin(time * 3.6 * speedMult) * 0.08 + smoothedVol * 0.42;
        nucleusMesh.scale.set(nucleusScale, nucleusScale, nucleusScale);
        const coreMix = 0.5 + 0.5 * Math.sin(time * 1.4);
        tempColA.lerpColors(colRose, colGold, coreMix);
        nucleusMat.emissive.copy(tempColA);
        nucleusMat.emissiveIntensity = 0.72 + activeBlend * 0.32 + smoothedVol * 0.55;

        acousticRings.forEach((ring) => {
          const ringPosAttr = ring.geom.attributes.position;
          const ringArr = ringPosAttr.array as Float32Array;
          const rBase = ring.radius * (1.0 + smoothedVol * 0.25);
          const ringMat = ring.line.material as THREE.LineBasicMaterial;
          ringMat.color.copy(ring.baseColor);
          ringMat.opacity = Math.min(0.9, ring.baseOpacity + smoothedVol * 0.2);

          for (let j = 0; j <= ringSegments; j++) {
            const theta = (j / ringSegments) * Math.PI * 2;
            const waveHarmonic = prefersReducedMotion
              ? 0
              : Math.sin(theta * 7 + time * ring.speed * speedMult + ring.phase) *
                  (0.05 + smoothedVol * 0.22) +
                Math.cos(theta * 3 - time * 1.8) * 0.03;
            const rCur = rBase + waveHarmonic;
            const baseZ = prefersReducedMotion
              ? 0
              : Math.sin(theta * 4 + time * 2.2) * (0.1 + smoothedVol * 0.16);

            ringArr[j * 3] = Math.cos(theta) * rCur;
            ringArr[j * 3 + 1] = Math.sin(theta) * rCur * Math.cos(ring.tiltX) - baseZ * Math.sin(ring.tiltX);
            ringArr[j * 3 + 2] = Math.sin(theta) * rCur * Math.sin(ring.tiltZ) + baseZ * Math.cos(ring.tiltZ);
          }

          ringPosAttr.needsUpdate = true;
        });

        if (particleGeom && !prefersReducedMotion) {
          const pArr = particleGeom.attributes.position.array as Float32Array;
          for (let p = 0; p < particleCount; p++) {
            particleAngles[p] += particleSpeeds[p] * 0.012 * speedMult * (1.0 + smoothedVol * 1.4);
            const r = particleRadii[p] * (1.0 + smoothedVol * 0.18);
            pArr[p * 3] = Math.cos(particleAngles[p]) * r;
            pArr[p * 3 + 2] = Math.sin(particleAngles[p]) * r;
          }
          particleGeom.attributes.position.needsUpdate = true;
        }
        if (particleMat) {
          particleMat.opacity = 0.78 + smoothedVol * 0.16;
        }

        masterGroup.rotation.y = (prefersReducedMotion ? 0.35 : time * 0.28 * speedMult) + pointerPosRef.current.x;
        masterGroup.rotation.x = (prefersReducedMotion ? 0 : Math.sin(time * 0.5) * 0.08) + pointerPosRef.current.y;

        renderer.render(scene, camera);
      };

      let isInView = true;
      let isLooping = false;

      const frameLoop = () => {
        if (!isInView || isDisposed) {
          isLooping = false;
          return;
        }
        renderSingleFrame();
        animId = requestAnimationFrame(frameLoop);
      };

      const startFrameLoop = () => {
        if (!isLooping && !isDisposed) {
          isLooping = true;
          animId = requestAnimationFrame(frameLoop);
        }
      };

      const orbObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            isInView = entry.isIntersecting;
            if (isInView) startFrameLoop();
          });
        },
        { threshold: 0.01, rootMargin: '50px' }
      );
      orbObserver.observe(container);

      const handleResize = () => {
        if (!container || !camera || !renderer) return;
        const w = container.clientWidth || 360;
        const h = container.clientHeight || 360;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        if (isInView) {
          renderSingleFrame();
        }
      };

      window.addEventListener('resize', handleResize);

      return () => {
        isDisposed = true;
        orbObserver.disconnect();
        cancelAnimationFrame(animId);
        window.removeEventListener('resize', handleResize);
        container.removeEventListener('pointerdown', handlePointerDown);
        container.removeEventListener('pointerenter', handlePointerEnter);
        container.removeEventListener('pointerleave', handlePointerLeave);
        container.removeEventListener('pointermove', handlePointerMove);

        if (renderer) {
          try {
            if (onContextLost) renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
            if (onContextRestored) renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
          } catch {}
        }

        try {
          renderer?.dispose();
          jellyGeom?.dispose();
          jellyMat?.dispose();
          nucleusGeom?.dispose();
          nucleusMat?.dispose();
          particleGeom?.dispose();
          particleMat?.dispose();
          acousticRings.forEach((r) => {
            r.geom.dispose();
            (r.line.material as THREE.Material).dispose();
          });
        } catch {}

        if (renderer?.domElement && renderer.domElement.parentNode) {
          renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
      };
    } catch {
      setHasWebGlError(true);
    }
  }, [hasWebGlError, size, externalVolumeRef]);

  // Animate 2D fallback core cleanly from volumeRef without React re-renders
  useEffect(() => {
    if (!hasWebGlError) return;
    let rafId = 0;
    const syncFallback = () => {
      const v = isConnected ? (externalVolumeRef ? externalVolumeRef.current : localVolumeRef.current) : 0;
      if (fallbackCoreRef.current) {
        fallbackCoreRef.current.style.transform = `scale(${(1 + v * 0.24).toFixed(3)})`;
      }
      if (fallbackGlowRef.current) {
        fallbackGlowRef.current.style.transform = `scale(${(1 + v * 0.36).toFixed(3)})`;
      }
      rafId = window.requestAnimationFrame(syncFallback);
    };
    rafId = window.requestAnimationFrame(syncFallback);
    return () => window.cancelAnimationFrame(rafId);
  }, [hasWebGlError, isConnected, externalVolumeRef]);

  const isMini = size === 'mini';
  const isActivePhase = orbPhase === 'thinking';

  if (isMini) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onClickRef.current?.()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClickRef.current?.();
          }
        }}
        className={`relative w-16 h-16 flex items-center justify-center cursor-pointer select-none ${className}`}
        aria-label="Voice assistant dock"
      >
        <div
          ref={fallbackGlowRef}
          className={`absolute inset-0 rounded-full blur-md transition-opacity duration-300 ${
            orbPhase === 'thinking' ? 'animate-spin' : ''
          }`}
          style={{
            background:
              'conic-gradient(from 0deg, #22d3ee, #8b5cf6, #fb7185, #fbbf24, #22d3ee)',
            opacity: isConnected ? 0.9 : 0.45,
          }}
        />
        <div
          ref={fallbackCoreRef}
          className="relative w-12 h-12 rounded-full flex items-center justify-center transition-transform duration-150 border border-white/70 shadow-[0_0_24px_rgba(139,92,246,0.55)] overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 32% 28%, #ffffff 0%, #22d3ee 28%, #8b5cf6 60%, #fb7185 84%, #fbbf24 100%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      onClick={() => onClickRef.current?.()}
      className={`relative w-72 h-72 sm:w-84 sm:h-84 md:w-96 md:h-96 flex items-center justify-center cursor-pointer transition-transform duration-300 hover:scale-[1.03] active:scale-[0.98] ${className}`}
      aria-label="Interactive Aurora Jelly Acoustic Visualizer"
    >
      {!hasWebGlError ? (
        <div ref={mountRef} className="w-full h-full flex items-center justify-center" />
      ) : (
        <div className="relative w-full h-full flex items-center justify-center select-none">
          {/* Fallback Glow: Unified Calm Aurora across listening & speaking */}
          <div ref={fallbackGlowRef} className="absolute inset-4 rounded-full pointer-events-none">
            <div
              className="absolute inset-0 rounded-full blur-3xl transition-opacity duration-300"
              style={{
                background:
                  'conic-gradient(from 0deg, rgba(34,211,238,0.48), rgba(139,92,246,0.48), rgba(251,113,133,0.46), rgba(251,191,36,0.42), rgba(34,211,238,0.48))',
                opacity: isConnected ? (isActivePhase ? 0.9 : 0.72) : 0.4,
              }}
            />
          </div>

          {[
            'rgba(34, 211, 238, 0.5)',
            'rgba(139, 92, 246, 0.48)',
            'rgba(251, 113, 133, 0.46)',
            'rgba(251, 191, 36, 0.44)',
          ].map((ringColor, idx) => (
            <div
              key={idx}
              className="absolute rounded-full border transition-all duration-300"
              style={{
                width: `${150 + idx * 42}px`,
                height: `${150 + idx * 42}px`,
                transform: `rotate(${idx * 38}deg)`,
                borderColor: ringColor,
              }}
            />
          ))}

          <div
            ref={fallbackCoreRef}
            className="relative w-40 h-40 sm:w-48 sm:h-48 rounded-full shadow-[0_0_48px_rgba(139,92,246,0.65)] flex items-center justify-center border border-white/60 overflow-hidden"
            style={{
              background:
                'radial-gradient(circle at 30% 28%, rgba(255,255,255,0.92) 0%, #22d3ee 24%, #8b5cf6 56%, #fb7185 82%, #fbbf24 100%)',
            }}
          >
            <div className="relative z-10 w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-white/35 backdrop-blur-md animate-pulse" />
          </div>
        </div>
      )}
    </div>
  );
});

Voice3DOrb.displayName = 'Voice3DOrb';

export default Voice3DOrb;
