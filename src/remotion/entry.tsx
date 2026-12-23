import { Composition, registerRoot } from 'remotion';
import { MikiVideoComposition } from './MikiVideoComposition';

function MikiRemotionRoot() {
  return (
    <Composition
      id="MikiStudioComposition"
      component={MikiVideoComposition}
      durationInFrames={240}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        title: 'MIKI AI Studio',
        subtitle: 'Voice-controlled motion rendering across Web & Desktop',
        badgeText: 'MIKI · STUDIO',
        theme: 'cyber',
      }}
    />
  );
}

registerRoot(MikiRemotionRoot);
