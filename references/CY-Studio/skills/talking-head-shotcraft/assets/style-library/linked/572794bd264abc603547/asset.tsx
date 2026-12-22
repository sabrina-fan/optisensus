import {makeScene2D, Rect} from '@motion-canvas/2d';
import {createRef} from '@motion-canvas/core';

export default makeScene2D(function* (view) {
  const panel = createRef<Rect>();
  view.add(<Rect ref={panel} width={360} height={240} fill="#ffb554" radius={24} x={-450} />);
  yield* panel().x(450, 1.2).to(-450, 1.2);
});
