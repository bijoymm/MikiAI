import React, { useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import * as Remotion from 'remotion';
import { CustomTsxErrorBoundary } from '../components/CustomTsxErrorBoundary';
import { DEFAULT_VIDEO_SCENES, THEME_PALETTES } from './videoStudio';

interface SceneInput {
  js: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  props: Record<string, unknown>;
}

{
  const root = createRoot(document.getElementById('miki-video')!);
  let player: PlayerRef | null = null;
  let initialRender: Promise<void> | undefined;
  let renderError: string | undefined;

  function start(input: SceneInput) {
    if (initialRender) return initialRender;
    initialRender = new Promise<void>((resolve, reject) => {
      const module = { exports: {} as Record<string, unknown> };
      const resolveModule = (name: string) => {
        if (name === 'react') return React;
        if (name === 'remotion') return Remotion;
        throw Error(`Module "${name}" is unavailable. Import from react or remotion.`);
      };
      const globals = { ...React, ...Remotion, React, THEME_PALETTES, DEFAULT_VIDEO_SCENES };
      const bindings = Object.entries(globals).filter(([name]) => name !== 'default');
      const run = new Function('module', 'exports', 'require', ...bindings.map(([name]) => name),
        `"use strict";\n${input.js}`);
      run(module, module.exports, resolveModule, ...bindings.map(([, value]) => value));
      const component = module.exports.default ?? module.exports.VideoCode
        ?? Object.values(module.exports).find(value => typeof value === 'function' ||
          (value !== null && typeof value === 'object' && '$$typeof' in value));
      if (typeof component !== 'function' && typeof component !== 'object') {
        throw Error('Export a React or Remotion component.');
      }
      const Scene = component as React.ComponentType<Record<string, unknown>>;
      const reportError = (message: string) => { renderError = message; reject(Error(message)); };
      function Composition(props: Record<string, unknown>) {
        const frame = Remotion.useCurrentFrame();
        return <CustomTsxErrorBoundary resetKey="scene" onError={reportError}>
          <Scene {...props} frame={frame} width={input.width} height={input.height}
            fps={input.fps} durationInFrames={input.frames} />
        </CustomTsxErrorBoundary>;
      }
      function Mount() {
        const ref = useRef<PlayerRef>(null);
        useLayoutEffect(() => { player = ref.current; resolve(); }, []);
        return <Player ref={ref} component={Composition} inputProps={input.props}
          durationInFrames={input.frames} fps={input.fps} compositionWidth={input.width}
          compositionHeight={input.height} style={{ width: '100vw', height: '100vh' }}
          numberOfSharedAudioTags={0} showPosterWhenUnplayed={false} />;
      }
      root.render(<Mount />);
    });
    return initialRender;
  }

  const render = async (frame: number, input?: SceneInput) => {
    if (input) await start(input);
    if (!player) throw Error('Scene is still loading.');
    player.seekTo(Math.round(frame));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    if (renderError) throw Error(renderError);
  };
  Object.assign(window, { mikiRenderVideoFrame: render });
  if (window.parent !== window) {
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.data?.type !== 'miki-video-frame') return;
      void render(event.data.frame, event.data.input).catch(error =>
        window.parent.postMessage({ type: 'miki-video-error', message: String(error) }, '*'));
    });
    window.parent.postMessage({ type: 'miki-video-ready' }, '*');
  }
}
