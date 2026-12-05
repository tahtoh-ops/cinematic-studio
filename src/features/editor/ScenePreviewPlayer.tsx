import React, { useEffect, useMemo, useRef } from 'react';
import type { SceneIRDocument, SceneIRNode, SceneLayer } from '../../../shared/scene-ir/types.ts';

interface ScenePreviewPlayerProps {
  sceneIr: SceneIRDocument;
  currentTimeSec: number;
  isPlaying: boolean;
  zoomMode?: 'fit' | '50' | '75' | '100';
  onSceneClick?: (sceneId: string) => void;
}

function easeCubicCinematic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function MotionGraphicOverlay({
  layer,
  localTime,
}: {
  layer: SceneLayer;
  localTime: number;
}) {
  if (localTime < layer.startOffsetSec) return null;
  const elapsed = localTime - layer.startOffsetSec;
  const enter = easeCubicCinematic(Math.min(1, elapsed / 0.6));
  const accent = layer.color || '#B69A66';
  const text = layer.text || '';

  const baseStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${layer.x}%`,
    top: `${layer.y}%`,
    transform: `translate(-50%, -50%) rotate(${layer.rotation}deg) scale(${layer.scale})`,
    opacity: layer.opacity * enter,
    pointerEvents: 'none',
  };

  switch (layer.motionType) {
    case 'counter': {
      const fromVal = Number(layer.motionConfig?.from ?? 0);
      const toVal = Number(layer.motionConfig?.to ?? 30);
      const suffix = String(layer.motionConfig?.suffix ?? '+ GEARS');
      const label = String(layer.motionConfig?.label ?? 'COUNT');
      const countP = easeCubicCinematic(Math.min(1, elapsed / 2.2));
      const currentVal = Math.round(fromVal + (toVal - fromVal) * countP);
      return (
        <div
          style={baseStyle}
          className="px-6 py-4 rounded-md bg-[#101112]/85 border border-[#B69A66]/45 text-center shadow-2xl"
        >
          <div className="font-display text-4xl sm:text-5xl font-bold tracking-tight tabular-nums" style={{ color: accent }}>
            {currentVal}
            {suffix}
          </div>
          <div className="font-mono-tabular text-[10px] tracking-[0.2em] text-[#A7AAA9] mt-1">{label}</div>
        </div>
      );
    }

    case 'date-reveal': {
      const subtitle = String(layer.motionConfig?.subtitle ?? '');
      return (
        <div style={baseStyle} className="text-center w-[84%]">
          <div className="mx-auto w-24 h-px mb-2" style={{ backgroundColor: accent }} />
          <div className="font-display text-4xl sm:text-5xl font-bold tracking-[0.12em] text-[#F2F0EA] drop-shadow-lg">
            {text}
          </div>
          {subtitle && (
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] mt-1.5" style={{ color: accent }}>
              {subtitle}
            </div>
          )}
        </div>
      );
    }

    case 'stamp-impact': {
      const slam = elapsed < 0.22 ? 1.4 - 0.4 * (elapsed / 0.22) : 1;
      return (
        <div
          style={{
            ...baseStyle,
            transform: `translate(-50%, -50%) rotate(${layer.rotation || -4}deg) scale(${slam})`,
          }}
          className="px-5 py-2.5 rounded border-2 bg-[#101112]/85 font-mono-tabular text-base sm:text-xl font-semibold tracking-[0.18em]"
        >
          <span style={{ color: accent, borderColor: accent }}>{text}</span>
        </div>
      );
    }

    case 'pen-circle': {
      const drawPct = Math.round(easeCubicCinematic(Math.min(1, elapsed / 0.9)) * 780);
      return (
        <div style={baseStyle} className="flex flex-col items-center">
          <svg width="160" height="96" viewBox="0 0 160 96" className="overflow-visible">
            <ellipse
              cx="80"
              cy="48"
              rx="70"
              ry="40"
              fill="none"
              stroke={accent}
              strokeWidth="2.5"
              strokeDasharray="780"
              strokeDashoffset={780 - drawPct}
              strokeLinecap="round"
            />
          </svg>
          <span className="font-mono-tabular text-[11px] tracking-[0.14em] mt-1" style={{ color: accent }}>
            {text}
          </span>
        </div>
      );
    }

    case 'gear-diagram': {
      const rot1 = (elapsed * 18) % 360;
      const rot2 = (-elapsed * 32) % 360;
      return (
        <div style={baseStyle} className="flex flex-col items-center">
          <svg width="180" height="180" viewBox="-100 -100 200 200">
            <g transform={`rotate(${rot1})`}>
              <circle cx="0" cy="0" r="82" fill="none" stroke={accent} strokeWidth="1.5" strokeDasharray="8 5" />
              <circle cx="0" cy="0" r="60" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1" />
              <line x1="-82" y1="0" x2="82" y2="0" stroke={accent} strokeOpacity="0.4" strokeWidth="1" />
              <line x1="0" y1="-82" x2="0" y2="82" stroke={accent} strokeOpacity="0.4" strokeWidth="1" />
            </g>
            <g transform={`translate(38,-28) rotate(${rot2})`}>
              <circle cx="0" cy="0" r="28" fill="none" stroke="#F2F0EA" strokeWidth="1.4" strokeDasharray="5 4" />
            </g>
          </svg>
          <div className="font-mono-tabular text-[10px] tracking-[0.18em] mt-1" style={{ color: accent }}>
            {text}
          </div>
        </div>
      );
    }

    case 'highlighter-swipe': {
      const widthPct = Math.round(easeCubicCinematic(Math.min(1, elapsed / 0.7)) * 100);
      return (
        <div style={baseStyle} className="relative px-4 py-1.5 w-[76%] text-center">
          <div
            className="absolute inset-y-0 left-0 rounded"
            style={{ width: `${widthPct}%`, backgroundColor: accent, opacity: 0.28 }}
          />
          <span className="relative font-mono-tabular text-xs sm:text-sm font-semibold tracking-[0.16em] text-[#F2F0EA]">
            {text}
          </span>
        </div>
      );
    }

    case 'kinetic-title': {
      const subtitle = String(layer.motionConfig?.subtitle ?? '');
      return (
        <div style={baseStyle} className="w-[86%] text-center">
          <div className="mx-auto w-28 h-px mb-3" style={{ backgroundColor: accent }} />
          <div className="font-display text-2xl sm:text-3xl font-bold tracking-[0.06em] text-[#F2F0EA] leading-tight">
            {text}
          </div>
          {subtitle && (
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] mt-2" style={{ color: accent }}>
              {subtitle}
            </div>
          )}
          <div className="mx-auto w-28 h-px mt-3" style={{ backgroundColor: accent }} />
        </div>
      );
    }

    default:
      return (
        <div
          style={baseStyle}
          className="px-3.5 py-1.5 rounded bg-[#101112]/80 border border-[#B69A66]/40 font-mono-tabular text-[11px] tracking-[0.14em] text-[#F2F0EA] whitespace-nowrap"
        >
          {text}
        </div>
      );
  }
}

export const ScenePreviewPlayer: React.FC<ScenePreviewPlayerProps> = ({
  sceneIr,
  currentTimeSec,
  isPlaying,
  zoomMode = 'fit',
  onSceneClick,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeScene: SceneIRNode = useMemo(() => {
    return (
      sceneIr.scenes.find((s) => currentTimeSec >= s.startTimeSec && currentTimeSec < s.endTimeSec) ??
      sceneIr.scenes[sceneIr.scenes.length - 1]
    );
  }, [sceneIr.scenes, currentTimeSec]);

  const narrationCue = useMemo(() => {
    const narrationMuted = sceneIr.tracks.find((t) => t.type === 'narration')?.muted;
    if (narrationMuted) return undefined;
    return sceneIr.globalAudio.find((a) => a.track === 'narration' && a.src);
  }, [sceneIr.globalAudio, sceneIr.tracks]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !narrationCue?.src) return;
    if (Math.abs(audio.currentTime - currentTimeSec) > 0.35) {
      audio.currentTime = Math.max(0, currentTimeSec - narrationCue.startSec);
    }
    audio.volume = Math.min(1, narrationCue.volume);
    if (isPlaying) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [isPlaying, currentTimeSec, narrationCue]);

  const localTime = Math.max(0, currentTimeSec - activeScene.startTimeSec);
  const progress = Math.max(0, Math.min(1, localTime / Math.max(0.1, activeScene.durationSec)));
  const eased = easeCubicCinematic(progress);

  const camScale =
    activeScene.camera.startScale +
    (activeScene.camera.endScale - activeScene.camera.startScale) * eased;
  const shiftX = (activeScene.camera.endX - activeScene.camera.startX) * eased;
  const shiftY = (activeScene.camera.endY - activeScene.camera.startY) * eased;

  const hiddenTracks = new Set(sceneIr.tracks.filter((t) => t.hidden).map((t) => t.type));
  const bgLayer = activeScene.layers.find((l) => (l.kind === 'image' || l.kind === 'archival-doc') && !hiddenTracks.has(l.track));
  const motionLayers = activeScene.layers.filter((l) => l.kind === 'motion-graphic' && !hiddenTracks.has(l.track));
  const showCaptions = !hiddenTracks.has('subtitle');

  let fadeOpacity = 1;
  if (activeScene.transitionIn === 'dip-to-black' && localTime < 0.4) {
    fadeOpacity = localTime / 0.4;
  } else if (activeScene.transitionOut === 'dip-to-black' && activeScene.durationSec - localTime < 0.45) {
    fadeOpacity = Math.max(0, (activeScene.durationSec - localTime) / 0.45);
  }

  const aspectClass =
    sceneIr.aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-full'
      : sceneIr.aspectRatio === '16:9'
        ? 'aspect-[16/9] w-full max-w-[780px]'
        : sceneIr.aspectRatio === '1:1'
          ? 'aspect-square max-h-full'
          : 'aspect-[4/5] max-h-full';

  const zoomScale =
    zoomMode === '50' ? 0.65 : zoomMode === '75' ? 0.82 : zoomMode === '100' ? 1 : 1;

  return (
    <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-[#0A0B0C] select-none">
      {narrationCue?.src && <audio ref={audioRef} src={narrationCue.src} preload="auto" />}
      <div
        onClick={() => onSceneClick?.(activeScene.id)}
        style={{ transform: `scale(${zoomScale})`, opacity: fadeOpacity }}
        className={`relative ${aspectClass} h-full bg-[#101112] border border-[#303438] shadow-2xl overflow-hidden cursor-pointer transition-opacity duration-150`}
      >
        {/* Camera-transformed visual background */}
        {bgLayer?.src ? (
          <img
            src={bgLayer.src}
            alt={bgLayer.name}
            referrerPolicy="no-referrer"
            style={{
              opacity: bgLayer.opacity,
              filter: bgLayer.blur > 0 ? `blur(${bgLayer.blur}px)` : undefined,
              transform: `translate(${-shiftX * 0.5}%, ${-shiftY * 0.5}%) scale(${camScale})`,
            }}
            className="absolute inset-0 w-full h-full object-cover will-change-transform"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-b from-[#17191B] to-[#101112] flex items-center justify-center text-xs text-[#A7AAA9]">
            No visual plate assigned
          </div>
        )}

        {/* Cinematic vignette */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 50% 45%, transparent 32%, rgba(16,17,18,${Math.min(
              0.94,
              0.48 + activeScene.lighting.vignette * 0.45
            ).toFixed(2)}) 100%)`,
          }}
        />

        {/* Camera-following spotlight */}
        {activeScene.camera.spotlightFollow && (
          <div
            className="absolute inset-0 pointer-events-none mix-blend-screen"
            style={{
              background: `radial-gradient(circle at ${(50 + shiftX * 0.4).toFixed(1)}% ${(45 + shiftY * 0.4).toFixed(
                1
              )}%, ${activeScene.lighting.ambientLightHex}26, transparent ${activeScene.camera.spotlightRadius}%)`,
            }}
          />
        )}

        {/* Motion Graphics & Titles */}
        {motionLayers.map((layer) => (
          <MotionGraphicOverlay key={layer.id} layer={layer} localTime={localTime} />
        ))}

        {/* Word-Synced Safe-Area Captions */}
        {showCaptions && activeScene.captionText && (
          <div className="absolute bottom-[10%] left-[7%] right-[7%] px-4 py-2.5 rounded bg-[#101112]/85 border border-[#B69A66]/35 text-center shadow-lg">
            {activeScene.wordTimings.length > 0 ? (
              <p className="text-xs sm:text-sm leading-relaxed text-[#F2F0EA]">
                {activeScene.wordTimings.map((wt, idx) => {
                  const isSpoken = currentTimeSec >= wt.startSec && currentTimeSec <= wt.endSec + 0.15;
                  return (
                    <span
                      key={`${wt.word}-${idx}`}
                      className={
                        isSpoken
                          ? 'text-[#B69A66] font-semibold transition-colors'
                          : wt.highlight
                            ? 'text-[#F2F0EA] font-medium'
                            : 'text-[#D6D3CB]'
                      }
                    >
                      {wt.word}{' '}
                    </span>
                  );
                })}
              </p>
            ) : (
              <p className="text-xs sm:text-sm leading-relaxed text-[#F2F0EA]">{activeScene.captionText}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
