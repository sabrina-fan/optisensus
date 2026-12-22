/**
 * Swap tests (design section 9): a template is filled with several different inputs, and every fill must pass the
 * program checks and keep the template's structure. Each fill is checked, filled, checked as a project and for its
 * layout, rendered small, measured, and its structure is scored against the template's own structure on the clock the
 * fill ends up with (the structure and transitions dimensions of scoreMeasures). The result is evidence.json.
 */
import type { Runtime } from '../../runtime';
import type { RetargetPlan } from '../retarget/index';
import { type Evidence, type TemplatePackage } from './types';
/** A fill passes when its structure score is at least the best fill's minus this (and every check passed). */
export declare const SWAP_MARGIN = 0.05;
export interface SwapFill {
    name: string;
    fill: RetargetPlan;
    assetsDir?: string;
}
/**
 * Fills that need no assets: a colour for every shot, and caption lines of three lengths in the template's script:
 * short (30% of the capacity), at the capacity (the probe text the capacity was measured with), and 30% over it, which
 * checkFill must refuse. A template without captions gets one fill of colours.
 */
export declare const generatedFills: (pkg: TemplatePackage) => SwapFill[];
export interface SwapOptions {
    templateDir: string;
    fills: SwapFill[];
    /** Each fill's project, render and measurements go to workDir/<fill name>/. */
    workDir: string;
    /** Render scale; default: the longer side about 320 pixels. */
    scale?: number;
    onFill?: (name: string, done: number, total: number) => void;
}
/** Runs the swap tests and writes evidence.json into the template directory. */
export declare const swapTest: (rt: Runtime, o: SwapOptions) => Promise<Evidence>;
