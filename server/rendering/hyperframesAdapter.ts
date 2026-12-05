import type { SceneIRDocument } from '../../shared/scene-ir/types.ts';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface HyperFramesBundle {
  engine: 'hyperframes';
  licenseNotice: string;
  indexHtml: string;
  manifestJson: string;
}

export function compileSceneIRToHyperFramesBundle(sceneIr: SceneIRDocument): HyperFramesBundle {
  const scenesJson = JSON.stringify(sceneIr, null, 2);

  const sceneSections = sceneIr.scenes
    .map((scene, idx) => {
      const bgLayer = scene.layers.find((l) => l.kind === 'image' || l.kind === 'archival-doc');
      const motionLayer = scene.layers.find((l) => l.kind === 'motion-graphic');
      return `
      <section class="hf-scene" data-scene-id="${escapeHtml(scene.id)}" data-start="${scene.startTimeSec}" data-end="${scene.endTimeSec}" style="z-index:${idx + 1};opacity:${idx === 0 ? 1 : 0};">
        ${bgLayer?.src ? `<img class="hf-bg" src="${escapeHtml(bgLayer.src)}" alt="${escapeHtml(scene.name)}" />` : ''}
        <div class="hf-vignette"></div>
        <div class="hf-spotlight"></div>
        <div class="hf-motion-wrap">
          <div class="hf-kicker">${escapeHtml(scene.name)}</div>
          <h2 class="hf-headline">${escapeHtml(motionLayer?.text || scene.name)}</h2>
        </div>
        <div class="hf-caption">${escapeHtml(scene.captionText)}</div>
      </section>`;
    })
    .join('\n');

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(sceneIr.title)} — HyperFrames Composition</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"></script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${sceneIr.width}px;
      height: ${sceneIr.height}px;
      background: #101112;
      color: #F2F0EA;
      overflow: hidden;
      font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
    }
    .hf-stage { position: relative; width: 100%; height: 100%; }
    .hf-scene { position: absolute; inset: 0; overflow: hidden; }
    .hf-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform-origin: center center; }
    .hf-vignette { position: absolute; inset: 0; background: radial-gradient(circle at 50% 45%, transparent 32%, rgba(16,17,18,0.86) 100%); }
    .hf-spotlight { position: absolute; inset: 0; background: radial-gradient(circle at 50% 42%, rgba(182,154,102,0.16), transparent 48%); mix-blend-mode: screen; }
    .hf-motion-wrap { position: absolute; top: 16%; left: 8%; right: 8%; text-align: center; }
    .hf-kicker { font-family: 'IBM Plex Mono', monospace; font-size: 20px; letter-spacing: 0.14em; color: #B69A66; margin-bottom: 14px; }
    .hf-headline { font-family: 'Cormorant Garamond', Georgia, serif; font-size: 64px; font-weight: 600; line-height: 1.08; color: #F2F0EA; text-shadow: 0 8px 32px rgba(0,0,0,0.85); }
    .hf-caption { position: absolute; bottom: 10%; left: 8%; right: 8%; padding: 18px 24px; background: rgba(16,17,18,0.78); border: 1px solid rgba(182,154,102,0.35); border-radius: 6px; font-size: 28px; line-height: 1.38; text-align: center; }
  </style>
</head>
<body>
  <main class="hf-stage">
    ${sceneSections}
  </main>
  <script>
    const SCENE_IR = ${scenesJson};
    const master = gsap.timeline({ paused: false });
    SCENE_IR.scenes.forEach((scene, i) => {
      const el = document.querySelector('[data-scene-id="' + scene.id + '"]');
      const bg = el.querySelector('.hf-bg');
      const headline = el.querySelector('.hf-headline');
      if (i > 0) master.to(el, { opacity: 1, duration: scene.transitionDurationSec || 0.5 }, scene.startTimeSec);
      if (bg) {
        master.fromTo(bg, { scale: scene.camera.startScale }, { scale: scene.camera.endScale, duration: scene.durationSec, ease: 'power1.inOut' }, scene.startTimeSec);
      }
      if (headline) {
        master.fromTo(headline, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'power3.out' }, scene.startTimeSec + 0.3);
      }
      if (i < SCENE_IR.scenes.length - 1) {
        master.to(el, { opacity: 0, duration: 0.45 }, scene.endTimeSec - 0.1);
      }
    });
    window.__HYPERFRAMES_TIMELINE__ = master;
    window.__seekHyperFrames = (timeSec) => master.seek(timeSec, false);
  </script>
</body>
</html>`;

  const manifestJson = JSON.stringify(
    {
      format: 'hyperframes-composition-v1',
      title: sceneIr.title,
      width: sceneIr.width,
      height: sceneIr.height,
      fps: sceneIr.fps,
      durationInSeconds: sceneIr.totalDurationSec,
      entry: 'index.html',
      license: 'Apache-2.0 (HyperFrames Compatible)',
    },
    null,
    2
  );

  return {
    engine: 'hyperframes',
    licenseNotice: 'Compatible with HeyGen HyperFrames (Apache 2.0). Render via HyperFrames Cloud API or headless Chromium + FFmpeg worker.',
    indexHtml,
    manifestJson,
  };
}
