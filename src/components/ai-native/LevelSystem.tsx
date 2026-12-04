import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DimensionId } from '../../lib/ai-native/model';
import { frameSize, levelLabel, posterSvg, type LevelVariant } from './level-layout';
import type { LevelScene } from './level-scene';

export interface LevelSystemProps {
  /** 0 to 5, continuous. The scene interpolates between level states. */
  progress: number;
  /** Six dimension scores, 0 to 5. They set the brightness and size of the six satellites. */
  dims?: Record<DimensionId, number> | null;
  variant: LevelVariant;
  /** Cycle 0 → 5 → 0 on its own. Ignored under reduced motion. */
  loop?: boolean;
  /**
   * Draw the static poster underneath (default). LevelSystemIsland passes false,
   * because it already rendered the poster at build time.
   */
  poster?: boolean;
  /** Force one renderer. Default: WebGPU, then WebGL. */
  renderer?: 'webgpu' | 'webgl';
  className?: string;
}

const REDUCED = '(prefers-reduced-motion: reduce)';

// The live canvas over a static poster. The poster is the first paint, the
// reduced-motion view and the fallback when there is no GPU or the context is
// lost. pixi.js arrives only through the dynamic import of level-scene, which
// in turn imports pixi-kit dynamically.
export default function LevelSystem({ progress, dims = null, variant, loop = false, poster = true, renderer, className }: LevelSystemProps) {
  const uid = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LevelScene | null>(null);
  const latest = useRef({ progress, dims });
  latest.current = { progress, dims };

  // 'poster': no canvas in the DOM. 'canvas': mounted, scene starting. 'live': scene running.
  const [phase, setPhase] = useState<'poster' | 'canvas' | 'live'>('poster');
  const [failed, setFailed] = useState(false);
  const wantCanvas = phase !== 'poster';

  // Decide on the client whether to try a canvas at all.
  useEffect(() => {
    if (failed) {
      setPhase('poster');
      return;
    }
    const mq = window.matchMedia(REDUCED);
    const apply = () => setPhase((cur) => (mq.matches ? 'poster' : cur === 'poster' ? 'canvas' : cur));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [failed]);

  useEffect(() => {
    if (!wantCanvas) return;
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    const host = root.closest<HTMLElement>('[data-level-root]') ?? root;
    let cancelled = false;
    let scene: LevelScene | null = null;
    let io: IntersectionObserver | null = null;
    let ro: ResizeObserver | null = null;
    const fail = () => {
      if (!cancelled) setFailed(true);
    };

    (async () => {
      const { createLevelScene } = await import('./level-scene');
      if (cancelled) return;
      const created = await createLevelScene(canvas, { variant, reducedMotion: false, loop, preference: renderer, onLost: fail });
      if (cancelled) {
        created?.dispose();
        return;
      }
      if (!created) {
        fail();
        return;
      }
      scene = created;
      sceneRef.current = created;
      created.setDims(latest.current.dims ?? null);
      created.setProgress(latest.current.progress);
      created.resize(root.clientWidth, root.clientHeight);
      ro = new ResizeObserver(() => created.resize(root.clientWidth, root.clientHeight));
      ro.observe(root);
      io = new IntersectionObserver(([entry]) => (entry.isIntersecting ? created.resume() : created.pause()), { rootMargin: '80px' });
      io.observe(root);
      host.setAttribute('data-level-live', '');
      setPhase('live');
    })().catch(fail);

    return () => {
      cancelled = true;
      io?.disconnect();
      ro?.disconnect();
      host.removeAttribute('data-level-live');
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [wantCanvas, variant, loop, renderer]);

  useEffect(() => {
    sceneRef.current?.setProgress(progress);
  }, [progress]);

  const dimsKey = dims ? Object.values(dims).join(',') : '';
  useEffect(() => {
    sceneRef.current?.setDims(latest.current.dims ?? null);
  }, [dimsKey]);

  // While the canvas is live the poster's foreground is hidden, so leave it alone.
  const live = phase === 'live';
  const frozen = useRef(progress);
  if (!live) frozen.current = Math.round(progress * 4) / 4;
  const posterProgress = frozen.current;
  const svg = useMemo(
    () => (poster ? posterSvg({ progress: posterProgress, variant, dims: latest.current.dims, uid }) : ''),
    [poster, posterProgress, variant, dimsKey, uid],
  );
  const { width, height } = frameSize(variant);

  return (
    <div
      ref={rootRef}
      className={className}
      data-level-root={poster ? '' : undefined}
      data-level-phase={phase}
      role={poster ? 'img' : undefined}
      aria-label={poster ? levelLabel(progress) : undefined}
      aria-hidden={poster ? undefined : true}
      style={poster ? { position: 'relative', width: '100%', aspectRatio: `${width} / ${height}` } : { position: 'absolute', inset: 0 }}
    >
      {poster && <div aria-hidden style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />}
      {wantCanvas && (
        <canvas
          key={`${variant}-${loop}-${renderer ?? 'auto'}`}
          ref={canvasRef}
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            opacity: live ? 1 : 0,
            transition: 'opacity 700ms ease',
          }}
        />
      )}
    </div>
  );
}
