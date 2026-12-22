/**
 * How a picture or footage fill sits in its shot. "cover" (the default) fills the shot and crops what lies outside it;
 * "contain" shows the whole material on a ground. Material made at other proportions than the canvas (a screenshot,
 * a page recorded at another size) loses its edges under cover, text included, and nothing fails: these warnings say
 * so before anything is rendered, with the numbers and the two ways out. Material much smaller than the shot is
 * blown up and looks soft; that is said too. Shown whole with "contain", the rest of the shot is a plain ground: a
 * portrait clip alone in the middle of an empty landscape shot. That is said too, with the way to design the shot.
 */
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
/** Cover may cut this share of the material's width or height before it is worth a warning: about a tenth. */
export declare const CROP_LIMIT = 0.1;
/** Shown at more than this many times its own pixels, a material looks soft. */
export declare const BLOW_UP_LIMIT = 1.5;
export type FitMode = 'cover' | 'contain';
interface Size {
    width: number;
    height: number;
}
/** How a material of size m sits in a shot of size c: its scale, and the share of it cover cuts or of the shot contain leaves to the ground. */
export interface Placement {
    fit: FitMode;
    /** Shown size over the material's own size. */
    scale: number;
    /** Which way the proportions differ: the material is wider than the shot, or taller. Absent when they agree. */
    wider?: boolean;
    /** cover: the share of the material's width (wider) or height cut off, both sides together. */
    cut: number;
    /** contain: the share of the shot's height (wider) or width left to the ground, both sides together. */
    ground: number;
}
export declare const placementOf: (m: Size, c: Size, fit: FitMode) => Placement;
/**
 * The colour along a material's edges when most of the edge is one colour (a page's ground, a plain backdrop): a
 * ground of that colour joins the material under contain. undefined when the edges are mixed.
 */
export declare const edgeColour: (rgb: Uint8Array, w: number, h: number) => string | undefined;
export interface FitInput {
    /** The fill's JSON path of the shot, its key ("picture" or "footage") and the path as the fill writes it. */
    at: string;
    key: 'picture' | 'footage';
    name: string;
    /** The file on disk, the fill's fit and ground, and for footage the first frame shown. */
    file: string;
    fit?: unknown;
    ground?: unknown;
    frame?: number;
}
/** Warnings about how a picture or footage fill will sit in a shot of the canvas: cropped by cover, or blown up. */
export declare const fitProblems: (rt: Runtime, canvas: Size, o: FitInput) => Promise<Problem[]>;
/** An item's file (fill.json "items") in its box: cropped by cover, or blown up; contain leaves the scene round it, which is fine. */
export declare const itemFitProblems: (rt: Runtime, canvas: Size, o: {
    at: string;
    key: "video" | "image";
    name: string;
    file: string;
    box: readonly number[];
    fit?: unknown;
}) => Promise<Problem[]>;
export {};
