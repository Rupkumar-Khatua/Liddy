import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface ArchitecturalReliefCanvasProps {
  scrollProgressRef: React.MutableRefObject<number>;
  isDark: boolean;
  className?: string;
}

// Reusable math helpers outside render loops to avoid GC churn
const _pointerTarget = new THREE.Vector2(0, 0);
const _pointerCurrent = new THREE.Vector2(0, 0);

// Safe Software WebGL probe — NEVER call loseContext() (Chromium blocks repeated context loss)
let _cachedSoftwareGl: boolean | null = null;
function detectSoftwareGl(): boolean {
  if (_cachedSoftwareGl !== null) return _cachedSoftwareGl;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      _cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    _cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return _cachedSoftwareGl;
  } catch {
    _cachedSoftwareGl = true;
    return true;
  }
}

function createEtchedGridTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    // Crisp architectural Swiss grid hairline etching
    const lineColor = isDark ? 'rgba(226, 232, 240, 0.24)' : 'rgba(17, 17, 19, 0.16)';
    const accentColor = isDark ? 'rgba(96, 165, 250, 0.52)' : 'rgba(29, 78, 216, 0.42)';
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;

    const divisions = 8;
    const step = size / divisions;
    for (let i = 1; i < divisions; i++) {
      const p = Math.round(i * step) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, 24);
      ctx.lineTo(p, size - 24);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(24, p);
      ctx.lineTo(size - 24, p);
      ctx.stroke();
    }

    // Perimeter technical register frame
    ctx.strokeStyle = isDark ? 'rgba(244, 244, 245, 0.34)' : 'rgba(17, 17, 19, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24.5, 24.5, size - 49, size - 49);

    // Subtle cobalt registration ticks at opposite corners
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(24, 52);
    ctx.lineTo(24, 24);
    ctx.lineTo(52, 24);
    ctx.moveTo(size - 24, size - 52);
    ctx.lineTo(size - 24, size - 24);
    ctx.lineTo(size - 52, size - 24);
    ctx.stroke();

    // Subtle ledger bar proportion marks (abstract data rhythm, zero text)
    ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(17, 17, 19, 0.12)';
    const barWidths = [170, 128, 210, 96, 152];
    barWidths.forEach((w, idx) => {
      ctx.fillRect(48, 344 + idx * 24, w, 6);
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPlateGeometry(width: number, height: number, depth: number, radius: number): THREE.ExtrudeGeometry {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw * 0.2, hh * 0.2);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geom.center();
  return geom;
}

function createContactShadowTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
    if (isDark) {
      grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
      grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      grad.addColorStop(0, 'rgba(17, 17, 19, 0.20)');
      grad.addColorStop(0.55, 'rgba(17, 17, 19, 0.08)');
      grad.addColorStop(1, 'rgba(17, 17, 19, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const ArchitecturalReliefCanvas: React.FC<ArchitecturalReliefCanvasProps> = ({
  scrollProgressRef,
  isDark,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [hasError, setHasError] = useState(false);
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const sceneMaterialsRef = useRef<{
    basePlate?: THREE.MeshPhysicalMaterial;
    midPlates: THREE.MeshPhysicalMaterial[];
    topPlate?: THREE.MeshPhysicalMaterial;
    accentBar?: THREE.MeshStandardMaterial;
    etchMat?: THREE.MeshBasicMaterial;
    shadowMat?: THREE.MeshBasicMaterial;
    etchTexLight?: THREE.CanvasTexture;
    etchTexDark?: THREE.CanvasTexture;
    shadowTexLight?: THREE.CanvasTexture;
    shadowTexDark?: THREE.CanvasTexture;
    keyLight?: THREE.DirectionalLight;
    hemiLight?: THREE.HemisphereLight;
    rimLight?: THREE.DirectionalLight;
    requestApplyTheme?: () => void;
  }>({ midPlates: [] });

  useEffect(() => {
    sceneMaterialsRef.current.requestApplyTheme?.();
  }, [isDark]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || hasError) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.classList.contains('reduced-motion'));

    const isSoftwareGl = detectSoftwareGl();
    let disposed = false;
    let frameId = 0;
    let isInView = true;

    let renderer: THREE.WebGLRenderer | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;

    const disposables: Array<{ dispose: () => void }> = [];

    try {
      const width = container.clientWidth || 520;
      const height = container.clientHeight || 460;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
      camera.position.set(0.35, 0.25, 6.2);

      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      container.appendChild(renderer.domElement);

      // Studio PBR Environment Reflections
      pmrem = new THREE.PMREMGenerator(renderer);
      envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTarget.texture;
      pmrem.dispose();
      pmrem = null;

      // Balanced 3-point warm key / cool hemisphere / architectural rim rig
      const hemiLight = new THREE.HemisphereLight(0xeef2f7, 0x71717a, isDarkRef.current ? 0.65 : 1.05);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff7ed, isDarkRef.current ? 1.85 : 2.1);
      keyLight.position.set(4.5, 5.2, 4.8);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x93c5fd, isDarkRef.current ? 1.35 : 0.9);
      rimLight.position.set(-4.2, -2.0, -2.8);
      scene.add(rimLight);

      // Composite 7-part architectural stacked plane relief
      const masterGroup = new THREE.Group();
      masterGroup.rotation.set(-0.34, -0.44, 0.08);
      scene.add(masterGroup);

      const etchTexLight = createEtchedGridTexture(false);
      const etchTexDark = createEtchedGridTexture(true);
      const shadowTexLight = createContactShadowTexture(false);
      const shadowTexDark = createContactShadowTexture(true);
      disposables.push(etchTexLight, etchTexDark, shadowTexLight, shadowTexDark);

      const baseGeom = createPlateGeometry(3.15, 2.28, 0.09, 0.08);
      const midGeom = createPlateGeometry(2.86, 2.02, 0.055, 0.07);
      const topGeom = createPlateGeometry(2.58, 1.78, 0.045, 0.06);
      const accentGeom = createPlateGeometry(0.11, 1.24, 0.036, 0.02);
      const pinGeom = new THREE.CylinderGeometry(0.032, 0.032, 0.16, 16);
      const etchGeom = new THREE.PlaneGeometry(2.52, 1.72);
      const shadowGeom = new THREE.PlaneGeometry(4.6, 3.6);
      disposables.push(baseGeom, midGeom, topGeom, accentGeom, pinGeom, etchGeom, shadowGeom);

      const basePlateMat = new THREE.MeshPhysicalMaterial({
        color: isDarkRef.current ? 0x1e2028 : 0xe4e4e0,
        metalness: 0.65,
        roughness: 0.38,
        clearcoat: 0.25,
      });

      const midPlateMatA = new THREE.MeshPhysicalMaterial({
        color: isDarkRef.current ? 0x2c303a : 0xd5d8de,
        metalness: 0.88,
        roughness: 0.22,
        clearcoat: 0.5,
      });

      const midPlateMatB = new THREE.MeshPhysicalMaterial({
        color: isDarkRef.current ? 0xcbd5e1 : 0xf8fafc,
        metalness: 0.06,
        roughness: 0.14,
        transmission: isSoftwareGl ? 0 : 0.72,
        thickness: 0.5,
        ior: 1.48,
        transparent: true,
        opacity: isSoftwareGl ? 0.58 : 0.86,
        depthWrite: false,
      });

      const topPlateMat = new THREE.MeshPhysicalMaterial({
        color: isDarkRef.current ? 0x151820 : 0xffffff,
        metalness: 0.12,
        roughness: 0.18,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
        transparent: true,
        opacity: isDarkRef.current ? 0.92 : 0.95,
      });

      const accentBarMat = new THREE.MeshStandardMaterial({
        color: isDarkRef.current ? 0x60a5fa : 0x1d4ed8,
        metalness: 0.42,
        roughness: 0.28,
      });

      const pinMat = new THREE.MeshStandardMaterial({
        color: isDarkRef.current ? 0x94a3b8 : 0x475569,
        metalness: 0.92,
        roughness: 0.2,
      });

      const etchMat = new THREE.MeshBasicMaterial({
        map: isDarkRef.current ? etchTexDark : etchTexLight,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });

      const shadowMat = new THREE.MeshBasicMaterial({
        map: isDarkRef.current ? shadowTexDark : shadowTexLight,
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
      });

      disposables.push(basePlateMat, midPlateMatA, midPlateMatB, topPlateMat, accentBarMat, pinMat, etchMat, shadowMat);

      const layerEntries: Array<{ obj: THREE.Object3D; baseZ: number; spreadZ: number }> = [];

      const baseMesh = new THREE.Mesh(baseGeom, basePlateMat);
      masterGroup.add(baseMesh);
      layerEntries.push({ obj: baseMesh, baseZ: -0.44, spreadZ: -0.62 });

      // Corner structural registration pins seated on the base plate
      const pinOffsets: Array<[number, number]> = [
        [-1.34, -0.92],
        [1.34, -0.92],
        [-1.34, 0.92],
        [1.34, 0.92],
      ];
      const pinGroup = new THREE.Group();
      pinOffsets.forEach(([x, y]) => {
        const pin = new THREE.Mesh(pinGeom, pinMat);
        pin.rotation.x = Math.PI / 2;
        pin.position.set(x, y, 0.06);
        pinGroup.add(pin);
      });
      masterGroup.add(pinGroup);
      layerEntries.push({ obj: pinGroup, baseZ: -0.40, spreadZ: -0.58 });

      const midMeshA = new THREE.Mesh(midGeom, midPlateMatA);
      midMeshA.position.set(0.08, 0.05, -0.14);
      masterGroup.add(midMeshA);
      layerEntries.push({ obj: midMeshA, baseZ: -0.14, spreadZ: -0.18 });

      const midMeshB = new THREE.Mesh(midGeom, midPlateMatB);
      midMeshB.position.set(-0.04, -0.02, 0.14);
      midMeshB.renderOrder = 2;
      masterGroup.add(midMeshB);
      layerEntries.push({ obj: midMeshB, baseZ: 0.14, spreadZ: 0.24 });

      const topGroup = new THREE.Group();
      const topMesh = new THREE.Mesh(topGeom, topPlateMat);
      topGroup.add(topMesh);

      const etchPlane = new THREE.Mesh(etchGeom, etchMat);
      etchPlane.position.z = 0.044;
      topGroup.add(etchPlane);

      const accentBar = new THREE.Mesh(accentGeom, accentBarMat);
      accentBar.position.set(-1.16, 0.14, 0.046);
      topGroup.add(accentBar);

      masterGroup.add(topGroup);
      layerEntries.push({ obj: topGroup, baseZ: 0.42, spreadZ: 0.68 });

      const shadowPlane = new THREE.Mesh(shadowGeom, shadowMat);
      shadowPlane.position.set(0.28, -1.62, -0.35);
      shadowPlane.rotation.x = -Math.PI / 2 + 0.08;
      scene.add(shadowPlane);

      const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 1;
      etchTexLight.anisotropy = maxAniso;
      etchTexDark.anisotropy = maxAniso;

      const applyTheme = () => {
        const dark = isDarkRef.current;
        basePlateMat.color.setHex(dark ? 0x1e2028 : 0xe4e4e0);
        midPlateMatA.color.setHex(dark ? 0x2c303a : 0xd5d8de);
        midPlateMatB.color.setHex(dark ? 0xcbd5e1 : 0xf8fafc);
        topPlateMat.color.setHex(dark ? 0x151820 : 0xffffff);
        topPlateMat.opacity = dark ? 0.92 : 0.95;
        accentBarMat.color.setHex(dark ? 0x60a5fa : 0x1d4ed8);
        pinMat.color.setHex(dark ? 0x94a3b8 : 0x475569);
        etchMat.map = dark ? etchTexDark : etchTexLight;
        etchMat.needsUpdate = true;
        shadowMat.map = dark ? shadowTexDark : shadowTexLight;
        shadowMat.needsUpdate = true;
        hemiLight.intensity = dark ? 0.65 : 1.05;
        keyLight.intensity = dark ? 1.85 : 2.1;
        rimLight.intensity = dark ? 1.35 : 0.9;
      };

      sceneMaterialsRef.current = {
        basePlate: basePlateMat,
        midPlates: [midPlateMatA, midPlateMatB],
        topPlate: topPlateMat,
        accentBar: accentBarMat,
        etchMat,
        shadowMat,
        etchTexLight,
        etchTexDark,
        shadowTexLight,
        shadowTexDark,
        keyLight,
        hemiLight,
        rimLight,
        requestApplyTheme: applyTheme,
      };

      const onPointerMove = (e: PointerEvent) => {
        if (prefersReducedMotion) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        _pointerTarget.set(
          Math.max(-1, Math.min(1, nx)) * 0.14,
          Math.max(-1, Math.min(1, ny)) * 0.10
        );
      };

      const onPointerLeave = () => {
        _pointerTarget.set(0, 0);
      };

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      container.addEventListener('pointerleave', onPointerLeave, { passive: true });

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setHasError(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

      let smoothedScroll = Math.max(0, Math.min(1, scrollProgressRef.current || 0));
      let elapsed = 0;
      let lastTime = performance.now();

      function afterDraw(cb: () => void) {
        if (!renderer || disposed) return;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const renderFrame = (dt: number) => {
        if (disposed || !renderer) return;
        elapsed += dt;

        const targetScroll = Math.max(0, Math.min(1, scrollProgressRef.current || 0));
        const scrollExpand = Math.min(1, targetScroll * 2.4);
        smoothedScroll = prefersReducedMotion
          ? 0.16
          : THREE.MathUtils.damp(smoothedScroll, scrollExpand, 4.2, dt);

        _pointerCurrent.x = THREE.MathUtils.damp(_pointerCurrent.x, _pointerTarget.x, 4.0, dt);
        _pointerCurrent.y = THREE.MathUtils.damp(_pointerCurrent.y, _pointerTarget.y, 4.0, dt);

        const idleYaw = prefersReducedMotion ? 0 : Math.sin(elapsed * 0.42) * 0.045;
        const idlePitch = prefersReducedMotion ? 0 : Math.cos(elapsed * 0.34) * 0.028;

        masterGroup.rotation.y = -0.44 + idleYaw + _pointerCurrent.x + smoothedScroll * 0.24;
        masterGroup.rotation.x = -0.32 + idlePitch + _pointerCurrent.y + smoothedScroll * 0.10;
        masterGroup.rotation.z = 0.08 - smoothedScroll * 0.04;
        masterGroup.position.y = Math.sin(elapsed * 0.55) * (prefersReducedMotion ? 0 : 0.03) + smoothedScroll * 0.12;

        // Smooth architectural layer separation driven by scroll depth
        for (const entry of layerEntries) {
          entry.obj.position.z = THREE.MathUtils.lerp(entry.baseZ, entry.spreadZ, smoothedScroll);
        }

        renderer.render(scene, camera);
      };

      // Pre-render immediate first frame for zero-latency visual presence
      renderFrame(0.016);

      const tick = () => {
        if (disposed || !isInView) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        renderFrame(dt);

        if (prefersReducedMotion) return;
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
        }
      };

      if (!prefersReducedMotion) {
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
        }
      }

      const io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((e) => e.isIntersecting);
          if (visible && !isInView) {
            isInView = true;
            lastTime = performance.now();
            if (!prefersReducedMotion) {
              if (isSoftwareGl) afterDraw(tick);
              else frameId = window.requestAnimationFrame(tick);
            }
          } else if (!visible) {
            isInView = false;
          }
        },
        { threshold: 0.02 }
      );
      io.observe(container);

      const handleResize = () => {
        if (!container || !renderer || disposed) return;
        const w = container.clientWidth || 520;
        const h = container.clientHeight || 460;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        renderFrame(0.016);
      };
      window.addEventListener('resize', handleResize);

      return () => {
        disposed = true;
        io.disconnect();
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerleave', onPointerLeave);
        if (renderer) {
          try {
            renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
            renderer.dispose();
            if (renderer.domElement.parentNode === container) {
              container.removeChild(renderer.domElement);
            }
          } catch {}
        }
        disposables.forEach((d) => {
          try {
            d.dispose();
          } catch {}
        });
        envTarget?.dispose();
        pmrem?.dispose();
      };
    } catch {
      setHasError(true);
    }
  }, [hasError, scrollProgressRef]);

  if (hasError) {
    return (
      <div className={`relative flex items-center justify-center ${className}`} aria-hidden="true">
        <svg viewBox="0 0 360 280" className="w-full h-full max-w-[440px]">
          <g transform="translate(180 140) rotate(-14) skewX(18)">
            <rect x="-112" y="-76" width="224" height="152" rx="10" fill={isDark ? '#18181b' : '#e4e4e0'} stroke={isDark ? 'rgba(255,255,255,0.14)' : 'rgba(17,17,19,0.14)'} />
            <rect x="-102" y="-66" width="204" height="132" rx="8" fill={isDark ? '#27272a' : '#f4f4f2'} stroke={isDark ? 'rgba(255,255,255,0.18)' : 'rgba(17,17,19,0.16)'} transform="translate(16 -16)" />
            <rect x="-92" y="-56" width="184" height="112" rx="6" fill={isDark ? '#0f1116' : '#ffffff'} stroke={isDark ? 'rgba(96,165,250,0.45)' : 'rgba(29,78,216,0.35)'} transform="translate(32 -32)" />
            <rect x="-52" y="-64" width="6" height="82" rx="2" fill={isDark ? '#60a5fa' : '#1d4ed8'} transform="translate(0 0)" />
          </g>
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className={`relative w-full h-full min-h-[340px] lg:min-h-[460px] select-none ${className}`}
      aria-label="Architectural layered workspace relief model"
    />
  );
};

export default ArchitecturalReliefCanvas;
