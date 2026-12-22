import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {Film, type Style} from './Film';
import type {SegmentEffect} from './Showcase';
import data from './data.json';

const settings = data as {selectedStyle?:Style; segmentEffect?:SegmentEffect};
registerRoot(() => <Composition id="TalkingHead" component={Film} fps={30} width={data.width}
  height={data.height} durationInFrames={data.frames} defaultProps={{style:settings.selectedStyle ?? 'route', segmentEffect:settings.segmentEffect ?? null}}/>);
