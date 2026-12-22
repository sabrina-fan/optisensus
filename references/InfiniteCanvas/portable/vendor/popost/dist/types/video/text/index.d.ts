/**
 * Text of a video: sample frames, have a reader read them, turn the lines into cues with roles.
 *
 * Reading is the slow part. By default every sampled frame (five a second) is read whole. With "every" above 1 it is
 * done in two passes: one frame in "every" is read whole, which finds every text and, when the video has captions,
 * the band they sit in; then the frames in between are read as a strip around that band, and text outside the band
 * keeps the timing of the whole-frame pass; a video without captions is read at the coarse rate only.
 *
 * Measured on 2026-11-20 with the RapidOCR tool on a loaded 8-core machine, one 17.8 s 1280x720 video: whole frames
 * 37 to 38 s; strips (30% of the frame, the least that reader still searches for lines in) 43 to 54 s, with one
 * extra caption cue. That reader's cost is per picture, not per pixel, so strips do not pay and are off by default.
 * What would pay is fewer pictures: finding the moments a caption changes from pixels and reading one frame per
 * stretch. That is not built.
 */
import type { Runtime } from '../../runtime';
import type { OnStage } from '../progress';
import type { TextReader, TextSample, TextTrack } from './types';
export { buildCues } from './cues';
export { commandTextReader, textReaderCommand } from './reader-command';
export type { CaptionHighlight, CaptionLook, TextCue, TextLine, TextReader, TextRole, TextSample, TextTrack } from './types';
export interface ReadTextOptions {
    /** Frames between samples of the caption band. Default: about a fifth of a second (6 at 30 fps). */
    step?: number;
    /** 1 (default): every sampled frame is read whole. Above 1: whole frames every "every" steps, caption strips between. */
    every?: number;
    /** Longer side of the pictures given to the reader. Default 1280: small text needs the pixels. */
    maxSide?: number;
    /** Told what is being done (taking frames out, the reader at work), for a progress line. */
    onStage?: OnStage;
}
export interface TextReading {
    samples: TextSample[];
    step: number;
    total: number;
    fps: number;
    whole?: number;
    strips?: number;
}
/** A horizontal band of the frame: top and bottom as fractions of the height. */
export interface Band {
    top: number;
    bottom: number;
}
/** The band that holds the captions of a track, with some air above and below; undefined when there are fewer than three. */
export declare const captionBandOf: (track: TextTrack) => Band | undefined;
/**
 * One sample per fine frame. A frame read whole keeps its lines. A frame read as a strip gets the strip's lines
 * (moved back into frame coordinates) plus, held from the last whole frame before it, the lines outside the band.
 */
export declare const mergeBandSamples: (whole: TextSample[], strips: TextSample[], band: Band) => TextSample[];
/**
 * A strip must not be too flat: readers treat a very wide, low picture as one line of text and skip looking for
 * lines in it (RapidOCR does above 8 to 1). The band is grown evenly until the strip is at most 6 to 1.
 */
export declare const readableBand: (band: Band, frameWidth: number, frameHeight: number) => Band;
/** Samples the video and has the reader read it: the raw lines, before any tracking. */
export declare const readSamples: (rt: Runtime, video: string, reader: TextReader, opts?: ReadTextOptions) => Promise<TextReading>;
/** Raw lines to cues. Kept apart from reading so that the rules can be re-run on saved samples at no cost. */
export declare const cuesOf: (r: TextReading) => TextTrack;
/**
 * The track with its bars looked at in the frames (bar.ts: which word was marked when; two words in a row whose mark
 * moves are a bar) and what is behind its caption lines' letters (look.ts), measured on the video's frames of those
 * lines; without captions enough, the track without a caption look.
 */
export declare const withCaptionLook: (rt: Runtime, video: string, track: TextTrack) => Promise<TextTrack>;
/** Reads a video's text and returns the cues in source frames. */
export declare const readText: (rt: Runtime, video: string, reader: TextReader, opts?: ReadTextOptions) => Promise<TextTrack>;
