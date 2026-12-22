import type { PreviewState } from '../../protocol';
import { type Obj } from './source';
/** Duplicate the scene and its owned overlays together, without copying a timeline-wide soundtrack. */
export declare const duplicateScene: (state: PreviewState, index: number) => {
    source: Obj;
    id: string;
} | undefined;
