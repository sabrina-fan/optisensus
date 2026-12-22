import type { Store } from '../app';
import type { EditActions } from './controller';
import { type Target } from './source';
type Box4 = [number, number, number, number];
declare const HANDLES: readonly ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
interface Drag {
    mode: 'move' | (typeof HANDLES)[number];
    x0: number;
    y0: number;
    box0: Box4;
    moved: boolean;
    target: Target;
}
export interface StageEdit {
    /** Moves the selected item by dx, dy pixels of the canvas; false when nothing with a box is selected. */
    nudge(dx: number, dy: number): boolean;
}
/** The box after a drag by dx, dy (fractions of the canvas), snapped to whole pixels of a W x H canvas. */
export declare const draggedBox: (d: Pick<Drag, "mode" | "box0">, dx: number, dy: number, W: number, H: number, keep: boolean) => Box4;
export declare const mountStageEdit: (frameBox: HTMLElement, iframe: HTMLIFrameElement, store: Store, edit: EditActions) => StageEdit;
export {};
