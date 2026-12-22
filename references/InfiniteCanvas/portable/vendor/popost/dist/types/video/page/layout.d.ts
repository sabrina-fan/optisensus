/**
 * layout(): what a text item's lines need, measured in the page after prepare(). Each text item is shown for the
 * measurement in its static state (no motion, no rotation) and put back as it was, so the picture does not change.
 */
import type { Resolved } from '../types';
import type { LayoutFact } from './contract';
import type { StageNodes } from './dom';
export declare const layoutOf: (nodes: StageNodes, r: Resolved, scale: number) => LayoutFact[];
