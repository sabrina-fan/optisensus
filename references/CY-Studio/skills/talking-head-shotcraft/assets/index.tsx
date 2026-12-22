import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {Film} from './Film';
import data from './data.json';

registerRoot(() => <Composition id="TalkingHead" component={Film} fps={30}
  durationInFrames={data.frames} width={data.width} height={data.height} />);
