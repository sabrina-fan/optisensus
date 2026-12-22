import { type Frame, type Lab, type Rect, type Rgb, type Seen } from './frame';
/**
 * The fill's core over the lines it was found on: the colour most lines agree on (within ΔE 10 of the median), and
 * the share of lines that do. at[k] is the measured fill on line k; away is what surrounds the strokes.
 */
export declare const coreOf: (frames: Frame[], boxes: Rect[], at: (Lab | undefined)[], away: Lab) => {
    rgb: Rgb;
    lab: Lab;
    share: number;
} | undefined;
/**
 * The far end of some seen colours from `away`: the median is moved to the quarter farthest from `away` among the
 * colours near it, while a sixth of all of them or more are still near it.
 */
export declare const farEnd: (seen: Seen[], away: Lab) => Seen | undefined;
/** A stroke this wide or wider, as a share of the reader's box height, is heavy (bold or heavier); thinner is regular. */
export declare const HEAVY_STROKE = 0.085;
/**
 * How wide the strokes are: runs of pixels nearer the core than the surround (half contrast), across and down, no
 * longer than a stroke can be; the median run of the thinner direction, over the lines, as a share of the box height.
 */
export declare const weightOf: (frames: Frame[], boxes: Rect[], core: Lab, away: Lab, lines?: number[]) => {
    stroke: number;
    weight: "heavy" | "regular";
} | undefined;
