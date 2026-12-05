import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import type { SceneIRDocument, SceneIRNode, SceneLayer } from '../../shared/scene-ir/types.ts';

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function easeCubicCinematic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function resolveLocalAssetDataUri(src: string | undefined, cache: Map<string, string>): string | null {
  if (!src) return null;
  if (cache.has(src)) return cache.get(src)!;

  let diskPath: string | null = null;
  if (src.startsWith('/src/assets/')) {
    diskPath = path.resolve(process.cwd(), src.slice(1));
  } else if (src.startsWith('/api/media/')) {
    const fname = path.basename(src);
    diskPath = path.resolve(process.cwd(), 'server', 'storage', 'media', fname);
  }

  if (diskPath && fs.existsSync(diskPath)) {
    const ext = path.extname(diskPath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const b64 = fs.readFileSync(diskPath).toString('base64');
    const uri = `data:${mime};base64,${b64}`;
    cache.set(src, uri);
    return uri;
  }
  return null;
}

function wrapCaptionLines(text: string, maxChars = 36): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) {
      if (line) lines.push(line.trim());
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line.trim());
  return lines.slice(0, 3);
}

function renderMotionGraphicSvg(
  layer: SceneLayer,
  localTime: number,
  width: number,
  height: number
): string {
  const activeStart = layer.startOffsetSec;
  if (localTime < activeStart) return '';

  const elapsed = localTime - activeStart;
  const enterP = easeCubicCinematic(Math.min(1, elapsed / 0.65));
  const cx = (layer.x / 100) * width;
  const cy = (layer.y / 100) * height;
  const accent = layer.color || '#B69A66';
  const rawText = layer.text || '';

  switch (layer.motionType) {
    case 'counter': {
      const fromVal = Number(layer.motionConfig?.from ?? 0);
      const toVal = Number(layer.motionConfig?.to ?? 30);
      const suffix = String(layer.motionConfig?.suffix ?? '+ GEARS');
      const label = String(layer.motionConfig?.label ?? 'COUNT');
      const countP = easeCubicCinematic(Math.min(1, elapsed / 2.4));
      const val = Math.round(fromVal + (toVal - fromVal) * countP);
      return `
        <g opacity="${enterP.toFixed(3)}" transform="translate(${cx}, ${cy + (1 - enterP) * 18})">
          <rect x="-280" y="-110" width="560" height="210" rx="10" fill="rgba(16,17,18,0.82)" stroke="${accent}" stroke-opacity="0.45" stroke-width="2" />
          <text x="0" y="-16" text-anchor="middle" fill="${accent}" font-family="DejaVu Serif, Georgia, serif" font-size="92" font-weight="bold">${val}${escXml(suffix)}</text>
          <text x="0" y="52" text-anchor="middle" fill="#A7AAA9" font-family="JetBrains Mono, monospace" font-size="24" letter-spacing="3">${escXml(label)}</text>
        </g>`;
    }

    case 'date-reveal': {
      const subtitle = String(layer.motionConfig?.subtitle ?? '');
      return `
        <g opacity="${enterP.toFixed(3)}" transform="translate(${cx}, ${cy + (1 - enterP) * 20})">
          <line x1="-180" y1="-65" x2="180" y2="-65" stroke="${accent}" stroke-width="2" stroke-opacity="0.7" />
          <text x="0" y="20" text-anchor="middle" fill="#F2F0EA" font-family="DejaVu Serif, Georgia, serif" font-size="96" font-weight="bold" letter-spacing="6">${escXml(rawText)}</text>
          ${subtitle ? `<text x="0" y="68" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="22" letter-spacing="3">${escXml(subtitle)}</text>` : ''}
        </g>`;
    }

    case 'stamp-impact': {
      const slam = elapsed < 0.25 ? 1.45 - 0.45 * (elapsed / 0.25) : 1.0;
      return `
        <g opacity="${Math.min(1, elapsed / 0.15).toFixed(3)}" transform="translate(${cx}, ${cy}) rotate(${layer.rotation || -4}) scale(${slam.toFixed(3)})">
          <rect x="-210" y="-48" width="420" height="96" rx="6" fill="rgba(16,17,18,0.85)" stroke="${accent}" stroke-width="4" />
          <rect x="-200" y="-38" width="400" height="76" rx="3" fill="none" stroke="${accent}" stroke-width="1.5" stroke-dasharray="6 4" />
          <text x="0" y="12" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="36" font-weight="bold" letter-spacing="4">${escXml(rawText)}</text>
        </g>`;
    }

    case 'pen-circle': {
      const dashTotal = 780;
      const drawP = easeCubicCinematic(Math.min(1, elapsed / 0.9));
      const offset = Math.round(dashTotal * (1 - drawP));
      return `
        <g transform="translate(${cx}, ${cy})">
          <ellipse cx="0" cy="0" rx="160" ry="96" fill="none" stroke="${accent}" stroke-width="5" stroke-dasharray="${dashTotal}" stroke-dashoffset="${offset}" stroke-linecap="round" />
          <text x="0" y="138" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="24" opacity="${enterP.toFixed(3)}">${escXml(rawText)}</text>
        </g>`;
    }

    case 'gear-diagram': {
      const rot1 = (elapsed * 18) % 360;
      const rot2 = (-elapsed * 32) % 360;
      return `
        <g opacity="${(enterP * 0.92).toFixed(3)}" transform="translate(${cx}, ${cy})">
          <g transform="rotate(${rot1.toFixed(2)})">
            <circle cx="0" cy="0" r="190" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="14 8" />
            <circle cx="0" cy="0" r="145" fill="none" stroke="${accent}" stroke-width="1.5" stroke-opacity="0.6" />
            <line x1="-190" y1="0" x2="190" y2="0" stroke="${accent}" stroke-width="1.2" stroke-opacity="0.45" />
            <line x1="0" y1="-190" x2="0" y2="190" stroke="${accent}" stroke-width="1.2" stroke-opacity="0.45" />
          </g>
          <g transform="translate(88, -62) rotate(${rot2.toFixed(2)})">
            <circle cx="0" cy="0" r="68" fill="none" stroke="#F2F0EA" stroke-width="1.8" stroke-dasharray="8 6" />
          </g>
          <text x="0" y="245" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="22" letter-spacing="3">${escXml(rawText)}</text>
        </g>`;
    }

    case 'highlighter-swipe': {
      const swipeW = Math.round(480 * easeCubicCinematic(Math.min(1, elapsed / 0.7)));
      return `
        <g opacity="${enterP.toFixed(3)}" transform="translate(${cx}, ${cy})">
          <rect x="-240" y="-28" width="${swipeW}" height="56" rx="4" fill="${accent}" fill-opacity="0.28" />
          <text x="0" y="10" text-anchor="middle" fill="#F2F0EA" font-family="JetBrains Mono, monospace" font-size="28" font-weight="bold" letter-spacing="3">${escXml(rawText)}</text>
        </g>`;
    }

    case 'kinetic-title': {
      const subtitle = String(layer.motionConfig?.subtitle ?? '');
      return `
        <g opacity="${enterP.toFixed(3)}" transform="translate(${cx}, ${cy + (1 - enterP) * 24})">
          <line x1="-220" y1="-90" x2="220" y2="-90" stroke="${accent}" stroke-width="2" />
          <text x="0" y="-12" text-anchor="middle" fill="#F2F0EA" font-family="DejaVu Serif, Georgia, serif" font-size="52" font-weight="bold" letter-spacing="3">${escXml(rawText)}</text>
          ${subtitle ? `<text x="0" y="42" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="20" letter-spacing="3">${escXml(subtitle)}</text>` : ''}
          <line x1="-220" y1="82" x2="220" y2="82" stroke="${accent}" stroke-width="2" />
        </g>`;
    }

    default: {
      return `
        <g opacity="${enterP.toFixed(3)}" transform="translate(${cx}, ${cy})">
          <rect x="-320" y="-32" width="640" height="64" rx="4" fill="rgba(16,17,18,0.82)" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5" />
          <text x="0" y="9" text-anchor="middle" fill="#F2F0EA" font-family="JetBrains Mono, monospace" font-size="22" letter-spacing="2">${escXml(rawText)}</text>
        </g>`;
    }
  }
}

export function renderFrameToPng(
  sceneIr: SceneIRDocument,
  globalTimeSec: number,
  assetCache: Map<string, string>
): Buffer {
  const { width, height } = sceneIr;
  const scene: SceneIRNode =
    sceneIr.scenes.find((s) => globalTimeSec >= s.startTimeSec && globalTimeSec < s.endTimeSec) ??
    sceneIr.scenes[sceneIr.scenes.length - 1];

  const localTime = Math.max(0, globalTimeSec - scene.startTimeSec);
  const progress = Math.max(0, Math.min(1, localTime / Math.max(0.1, scene.durationSec)));
  const eased = easeCubicCinematic(progress);

  const camScale = scene.camera.startScale + (scene.camera.endScale - scene.camera.startScale) * eased;
  const camShiftX = ((scene.camera.endX - scene.camera.startX) / 100) * width * eased;
  const camShiftY = ((scene.camera.endY - scene.camera.startY) / 100) * height * eased;

  const bgLayer = scene.layers.find((l) => l.kind === 'image' || l.kind === 'archival-doc');
  const bgUri = resolveLocalAssetDataUri(bgLayer?.src, assetCache);

  const motionOverlays = scene.layers
    .filter((l) => l.kind === 'motion-graphic')
    .map((l) => renderMotionGraphicSvg(l, localTime, width, height))
    .join('\n');

  // Active caption line
  const captionLines = wrapCaptionLines(scene.captionText, width > height ? 56 : 34);
  const captionBoxH = Math.max(88, captionLines.length * 40 + 36);
  const captionY = height - Math.round(height * 0.14) - captionBoxH / 2;

  // Fade envelope on scene transitions
  let fadeOpacity = 1;
  if (scene.transitionIn === 'dip-to-black' && localTime < 0.45) {
    fadeOpacity = localTime / 0.45;
  } else if (scene.transitionOut === 'dip-to-black' && scene.durationSec - localTime < 0.5) {
    fadeOpacity = Math.max(0, (scene.durationSec - localTime) / 0.5);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <radialGradient id="vignette" cx="50%" cy="46%" r="65%">
      <stop offset="35%" stop-color="#101112" stop-opacity="0.1" />
      <stop offset="100%" stop-color="#101112" stop-opacity="${Math.min(0.95, 0.55 + scene.lighting.vignette * 0.4).toFixed(2)}" />
    </radialGradient>
    <radialGradient id="spotlight" cx="${(50 + (camShiftX / width) * 30).toFixed(1)}%" cy="${(45 + (camShiftY / height) * 30).toFixed(1)}%" r="${scene.camera.spotlightRadius}%">
      <stop offset="0%" stop-color="${scene.lighting.ambientLightHex}" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#101112" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="#101112" />
  <g opacity="${fadeOpacity.toFixed(3)}">
    ${
      bgUri
        ? `<g transform="translate(${(width / 2 - camShiftX).toFixed(2)}, ${(height / 2 - camShiftY).toFixed(2)}) scale(${camScale.toFixed(4)}) translate(${(-width / 2).toFixed(2)}, ${(-height / 2).toFixed(2)})">
            <image href="${bgUri}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" opacity="${(bgLayer?.opacity ?? 0.95).toFixed(2)}" />
          </g>`
        : ''
    }
    <rect width="${width}" height="${height}" fill="url(#vignette)" />
    ${scene.camera.spotlightFollow ? `<rect width="${width}" height="${height}" fill="url(#spotlight)" />` : ''}
    ${motionOverlays}
    ${
      captionLines.length > 0
        ? `<g transform="translate(${width / 2}, ${captionY})">
            <rect x="${-Math.round(width * 0.42)}" y="${-captionBoxH / 2}" width="${Math.round(width * 0.84)}" height="${captionBoxH}" rx="8" fill="rgba(16,17,18,0.84)" stroke="#B69A66" stroke-opacity="0.35" stroke-width="1.5" />
            ${captionLines
              .map(
                (line, idx) =>
                  `<text x="0" y="${Math.round((idx - (captionLines.length - 1) / 2) * 38 + 10)}" text-anchor="middle" fill="#F2F0EA" font-family="DejaVu Sans, sans-serif" font-size="28">${escXml(line)}</text>`
              )
              .join('\n')}
          </g>`
        : ''
    }
  </g>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
  });
  return resvg.render().asPng();
}

export function generatePythonSkiaExportScript(sceneIr: SceneIRDocument): string {
  return `#!/usr/bin/env python3
"""
Cinematic Code Engine — Python/Skia Export Script
Adapted from Moh4696/cinematic-skill (MIT License).
Requires: pip install skia-python numpy pillow
"""
import json

SCENE_IR = ${JSON.stringify(sceneIr, null, 2)}

def describe_render_plan():
    print(f"Title: {SCENE_IR['title']} ({SCENE_IR['width']}x{SCENE_IR['height']} @ {SCENE_IR['fps']}fps)")
    for s in SCENE_IR['scenes']:
        print(f"  Scene {s['index']+1}: {s['name']} [{s['startTimeSec']}s -> {s['endTimeSec']}s] move={s['camera']['move']}")

if __name__ == '__main__':
    describe_render_plan()
`;
}
