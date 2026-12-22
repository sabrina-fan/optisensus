import type { PreviewState } from '../../protocol';
import { type Obj } from './source';
/** Ripple-delete a scene in one source revision, preserving the remaining media's source clocks. */
export declare const removeScene: (state: PreviewState, index: number) => Obj | undefined;
