import type { Runtime } from '../../runtime';
import type { Box, Canvas, TextStyle } from '../types';
import type { Capacity } from './types';
export declare const charsOf: (text: string) => string[];
export declare const isWide: (ch: string) => boolean;
/** Full-width characters and the others (spaces included) of a line. */
export declare const countScripts: (text: string) => {
    wide: number;
    narrow: number;
};
/** The script of a text: CJK when full-width characters are at least as many as the other visible ones. */
export declare const scriptOf: (text: string) => "cjk" | "latin";
/**
 * The share of a band a line takes: a full-width character takes 1/cjk of it, any other 1/latin. A line fits when this
 * is at most 1. Mixed lines ("AI 带货") are counted this way too; the swap test's layout check is the final word.
 */
export declare const usageOf: (text: string, cap: Pick<Capacity, "cjk" | "latin">) => number;
/** Probe text: everyday sentences, so that Latin word wrapping and CJK punctuation rules are what real lines meet. */
export declare const PROBE_TEXT: {
    readonly cjk: readonly ["今天我们聊一聊怎样在三分钟里做出一条好看的短视频，先选题，再拍摄和剪辑，最后发布并复盘。每一步都有方法，也有常见的坑，跟着做就不会走弯路，第一次也能做好。", "很多人以为好内容靠运气，其实靠的是结构：开头一句话抓住人，中间三个要点讲清楚，结尾告诉观众下一步做什么。照着这个顺序写，你的视频会更容易被看完。"];
    readonly latin: readonly ["Here is how to make a short video that people watch to the end: pick one idea, show it in the first second, cut every line that does not help, and end with one clear thing to do next time.", "Three small things changed my mornings this year. I wake up at the same time every day, I drink a glass of water before coffee, and I write down the one task that would make the day count.", "Most people think good videos need luck, but they need a plan: a strong first line, three points that are easy to follow, and an ending that tells the viewer exactly what to do after watching."];
};
/** The first n characters of probe text j of a script (repeated when it is too short), without trailing spaces. */
export declare const probeText: (script: "cjk" | "latin", j: number, n: number) => string;
export interface Band {
    canvas: Canvas;
    box: Box;
    style: TextStyle;
}
export declare const estimateCapacity: (b: Band) => Capacity;
/**
 * The capacities of boxes of text on one canvas, measured: every prefix of every probe text is laid out in each box
 * (one page, one layout call), and the capacity of a probe text is the length before its first prefix that does not
 * fit. A script's capacity is the smallest over its probe texts, so any line of that length fits as the probes did.
 */
export declare const measureCapacities: (rt: Runtime, bands: Band[]) => Promise<Capacity[]>;
export declare const measureCapacity: (rt: Runtime, b: Band) => Promise<Capacity>;
