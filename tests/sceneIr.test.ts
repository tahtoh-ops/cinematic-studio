import { describe, expect, it } from 'vitest';
import { createAntikytheraDemoProject } from '../server/database/seedData.ts';
import {
  SCENE_IR_VERSION,
  getDimensionsForAspectRatio,
  migrateSceneIR,
} from '../shared/scene-ir/types.ts';
import { compileSceneIRToHyperFramesBundle } from '../server/rendering/hyperframesAdapter.ts';
import { compileSceneIRToRemotionProject } from '../server/rendering/remotionAdapter.ts';
import { generatePythonSkiaExportScript } from '../server/rendering/cinematicCodeAdapter.ts';
import { generateSrt, generateVtt } from '../server/rendering/subtitleGenerator.ts';

describe('Scene IR & Engine Compilers', () => {
  const demo = createAntikytheraDemoProject();
  const sceneIr = demo.versions[0].sceneIr;

  it('validates and migrates Scene IR documents with Zod schema', () => {
    const raw = JSON.parse(JSON.stringify(sceneIr));
    delete raw.schemaVersion;
    const migrated = migrateSceneIR(raw);
    expect(migrated.schemaVersion).toBe(SCENE_IR_VERSION);
    expect(migrated.scenes.length).toBe(5);
    expect(migrated.totalDurationSec).toBe(45);
    expect(getDimensionsForAspectRatio('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(getDimensionsForAspectRatio('16:9')).toEqual({ width: 1920, height: 1080 });
  });

  it('compiles HyperFrames standalone HTML/GSAP composition bundle', () => {
    const bundle = compileSceneIRToHyperFramesBundle(sceneIr);
    expect(bundle.engine).toBe('hyperframes');
    expect(bundle.indexHtml).toContain('gsap.timeline');
    expect(bundle.indexHtml).toContain('1901');
    const manifest = JSON.parse(bundle.manifestJson);
    expect(manifest.width).toBe(1080);
    expect(manifest.height).toBe(1920);
  });

  it('compiles Remotion Root and Composition TSX files', () => {
    const remotion = compileSceneIRToRemotionProject(sceneIr);
    expect(remotion.engine).toBe('remotion');
    expect(remotion.rootTsx).toContain('RemotionRoot');
    expect(remotion.compositionTsx).toContain('DocumentaryComposition');
    expect(remotion.packageJson).toContain('remotion');
  });

  it('generates SRT, WebVTT subtitles, and Python/Skia export script', () => {
    const srt = generateSrt(sceneIr);
    const vtt = generateVtt(sceneIr);
    const py = generatePythonSkiaExportScript(sceneIr);

    expect(srt).toContain('00:00:00,');
    expect(srt).toContain('-->');
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(py).toContain('def describe_render_plan()');
  });
});
