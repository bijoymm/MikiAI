import { Composition, registerRoot } from 'remotion';
import { DEFAULT_VIDEO_SCENES } from '../services/videoStudio';
import { MikiVideoComposition } from './MikiVideoComposition';

function MikiRemotionRoot() {
  return (
    <Composition
      id="MikiStudioComposition"
      component={MikiVideoComposition}
      durationInFrames={360}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        title: 'Future of Smart Automation',
        subtitle: 'Turn any idea or topic into a crisp multi-scene MP4 motion video.',
        badgeText: 'TOPIC · STORY',
        theme: 'cyber',
        scenes: DEFAULT_VIDEO_SCENES,
        voiceoverUrl: null,
        musicUrl: null,
        musicVolume: 0.15,
        enableCaptions: false,
        muteAudio: false,
      }}
    />
  );
}

registerRoot(MikiRemotionRoot);
