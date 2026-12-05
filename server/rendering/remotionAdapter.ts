import type { SceneIRDocument } from '../../shared/scene-ir/types.ts';

export interface RemotionProjectFiles {
  engine: 'remotion';
  licenseNotice: string;
  rootTsx: string;
  compositionTsx: string;
  sceneDataJson: string;
  packageJson: string;
}

export function compileSceneIRToRemotionProject(sceneIr: SceneIRDocument): RemotionProjectFiles {
  const durationInFrames = Math.max(1, Math.round(sceneIr.totalDurationSec * sceneIr.fps));
  const safeId = sceneIr.projectId.replace(/[^a-zA-Z0-9-]/g, '-');

  const rootTsx = `import React from 'react';
import { Composition } from 'remotion';
import { DocumentaryComposition } from './DocumentaryComposition';
import sceneData from './scene-data.json';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="${safeId}"
      component={DocumentaryComposition}
      durationInFrames={${durationInFrames}}
      fps={${sceneIr.fps}}
      width={${sceneIr.width}}
      height={${sceneIr.height}}
      defaultProps={{ sceneIr: sceneData }}
    />
  );
};
`;

  const compositionTsx = `import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

export const DocumentaryComposition: React.FC<{ sceneIr: any }> = ({ sceneIr }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: '#101112', color: '#F2F0EA' }}>
      {sceneIr.scenes.map((scene: any) => {
        const fromFrame = Math.round(scene.startTimeSec * fps);
        const durFrames = Math.max(1, Math.round(scene.durationSec * fps));
        const localFrame = frame - fromFrame;
        const scale = interpolate(
          Math.max(0, Math.min(localFrame, durFrames)),
          [0, durFrames],
          [scene.camera.startScale, scene.camera.endScale]
        );
        const bgLayer = scene.layers.find((l: any) => l.kind === 'image' || l.kind === 'archival-doc');
        const motionLayer = scene.layers.find((l: any) => l.kind === 'motion-graphic');

        return (
          <Sequence key={scene.id} from={fromFrame} durationInFrames={durFrames}>
            <AbsoluteFill>
              {bgLayer?.src ? (
                <Img
                  src={bgLayer.src}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', transform: \`scale(\${scale})\` }}
                />
              ) : null}
              <AbsoluteFill
                style={{
                  background: 'radial-gradient(circle at 50% 45%, transparent 30%, rgba(16,17,18,0.85) 100%)',
                }}
              />
              {motionLayer ? (
                <div style={{ position: 'absolute', top: '16%', left: '8%', right: '8%', textAlign: 'center' }}>
                  <div style={{ fontSize: 56, fontWeight: 600, color: motionLayer.color || '#B69A66' }}>
                    {motionLayer.text}
                  </div>
                </div>
              ) : null}
              <div
                style={{
                  position: 'absolute',
                  bottom: '10%',
                  left: '8%',
                  right: '8%',
                  padding: '16px 22px',
                  backgroundColor: 'rgba(16,17,18,0.82)',
                  border: '1px solid rgba(182,154,102,0.35)',
                  borderRadius: 6,
                  fontSize: 28,
                  textAlign: 'center',
                }}
              >
                {scene.captionText}
              </div>
            </AbsoluteFill>
          </Sequence>
        );
      })}
      {sceneIr.globalAudio
        .filter((a: any) => a.src)
        .map((a: any) => (
          <Audio key={a.id} src={a.src} volume={a.volume} />
        ))}
    </AbsoluteFill>
  );
};
`;

  const packageJson = JSON.stringify(
    {
      name: `remotion-${safeId}`,
      version: '1.0.0',
      private: true,
      scripts: {
        studio: 'npx remotion studio',
        render: `npx remotion render ${safeId} out/video.mp4`,
      },
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
        remotion: '^4.0.0',
      },
    },
    null,
    2
  );

  return {
    engine: 'remotion',
    licenseNotice: 'Remotion requires compliance with the Remotion License (free for individuals/small teams <=3; commercial company license required for larger orgs or automated SaaS rendering).',
    rootTsx,
    compositionTsx,
    sceneDataJson: JSON.stringify(sceneIr, null, 2),
    packageJson,
  };
}
