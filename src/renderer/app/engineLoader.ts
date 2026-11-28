/**
 * Loads the real WebGL engine if it exists and initialises; otherwise falls back to the mock.
 * import.meta.glob resolves to {} when ../engine/index.ts is missing, so the app builds and runs
 * before (or without) the engine.
 */
import type { CanvasSpec } from '../../shared/protocol';
import type { CreateEngine, PaintEngine, PlaybackSpeed } from '../engine/api';
import { createMockEngine } from './mockEngine';

export interface LoadedEngine {
  engine: PaintEngine;
  mock: boolean;
  /** Why the mock is in use (when it was not explicitly requested). */
  reason?: string;
}

const realModules = import.meta.glob<{ createEngine?: CreateEngine }>('../engine/index.ts');

export async function loadEngine(opts: {
  forceMock: boolean;
  spec?: Partial<CanvasSpec>;
  speed?: PlaybackSpeed;
}): Promise<LoadedEngine> {
  const engineOpts = { spec: opts.spec, speed: opts.speed };
  if (opts.forceMock) return { engine: createMockEngine(engineOpts), mock: true };
  const loader = realModules['../engine/index.ts'];
  if (!loader) {
    return { engine: createMockEngine(engineOpts), mock: true, reason: 'Paint engine not found in this build.' };
  }
  try {
    const mod = await loader();
    if (typeof mod.createEngine !== 'function') throw new Error('engine/index.ts does not export createEngine');
    return { engine: mod.createEngine(engineOpts), mock: false };
  } catch (err) {
    console.error('[studio] real engine failed, using mock:', err);
    return {
      engine: createMockEngine(engineOpts),
      mock: true,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
