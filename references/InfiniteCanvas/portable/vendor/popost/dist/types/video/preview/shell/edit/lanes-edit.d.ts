import type { Store } from '../app';
import type { EditActions } from './controller';
import { type Obj, type SnapTarget, type Target } from './source';
type Mode = 'move' | 'start' | 'end' | 'border';
interface Drag {
    mode: Mode;
    x0: number;
    track: HTMLElement;
    /** Frames of the item (start .. end-1), or of the segment whose end is dragged. */
    start: number;
    end: number;
    target?: Target;
    span?: Obj;
    border?: number;
    /** Placed on spoken words: not dragged (lead and hold are set in the panel). */
    phrase?: boolean;
    moved: boolean;
    result?: {
        start: number;
        end: number;
        snap: SnapTarget;
    };
}
/** The frames a drag by delta gives, at least one frame long. */
export declare const dragResult: (d: Pick<Drag, "mode" | "start" | "end">, delta: number, targets: readonly SnapTarget[], pxPerFrame: number) => {
    start: number;
    end: number;
    snap: SnapTarget;
};
export declare const mountLanesEdit: (lanes: HTMLElement, store: Store, edit: EditActions) => void;
export {};
