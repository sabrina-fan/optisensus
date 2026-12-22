/**
 * Bars round the picture: bands along the edges that never change through the whole video, as when a picture of other
 * proportions is letterboxed or pillarboxed (black bars, or a flat ground), with whatever stays drawn on them (a title
 * strip, a logo). A band's rows need not each be flat: a still title in the top bar kept 41% of a 9:16 frame of black
 * and white around a 16:9 window, which then held too little of the box for any of its cuts to show. The band as a whole
 * is mostly one flat level, though: a still picture round an element that pops in is no bar. The cuts are judged inside the box
 * the bands leave: averaged over the whole frame, a change inside a third of it stays under every threshold (a 16:9
 * picture of four shots between the bars of a 9:16 frame: none of the three cuts was found). Found from measure's own
 * thumbnails, before there are shots. No bands, bands of less than MIN_BARS of the frame, or a box of less than
 * MIN_LIVE of it leave the frame whole, and the measure as it was.
 */
import type { Thumbs } from './pixels';
export interface LiveBox {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** The box of the picture inside the bars, in thumbnail pixels; undefined when the frame is to be judged whole. */
export declare const liveBox: (t: Thumbs) => LiveBox | undefined;
/** The thumbnails cut to a box. */
export declare const cropThumbs: (t: Thumbs, b: LiveBox) => Thumbs;
