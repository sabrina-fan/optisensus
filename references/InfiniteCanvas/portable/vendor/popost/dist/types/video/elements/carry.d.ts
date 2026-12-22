import type { Transcript } from '../speech/types';
import type { DroppedShot, Template, TemplateEffect, TemplateElements } from '../template/types';
import type { TextTrack } from '../text/types';
import type { Measure } from '../types';
import { type Elements, type Layer, type ShotReading } from './types';
/** A screen or footage layer this large (share of the frame) makes a shot full-frame footage or a recording. */
export declare const FULL_FRAME = 0.8;
/** In a designed shot every picture is smaller than this share of the frame. */
export declare const DESIGNED = 0.6;
/** Full-frame footage or a recording, a designed picture, or neither clearly. */
export declare const frameOf: (layers: readonly Layer[], layout: string) => "full" | "designed" | undefined;
/** The first shot (from 0) of the run of dropped shots at the end, or undefined when the reading drops none there. */
export declare const droppedFrom: (e: Elements, shots: number) => number | undefined;
/** A measurement (and its text and speech) ending at frame end: the shots before it, the text and the words on screen or said before it. */
export declare const endAt: (o: {
    measure: Measure;
    text?: TextTrack;
    transcript?: Transcript;
}, end: number) => {
    measure: Measure;
    text?: TextTrack;
    transcript?: Transcript;
};
/** The shots dropped whole at the end, for the template's note. */
export declare const droppedShots: (e: Elements, m: Measure, from: number) => DroppedShot[];
/** What the template keeps of one shot's reading. runsOn: false for a part of a shot cut in two that does not end it. */
export declare const shotElements: (s: ShotReading, runsOn?: boolean) => TemplateElements;
/**
 * The effect into shot k (from 0) of the measurement the reading numbers, when the reading saw one: its length on the
 * template's clock (ratio: template frames per source frame), which scene draws it, and its picture (picture: the path
 * the template keeps for a file describe wrote).
 */
export declare const shotEffect: (e: Elements, m: Measure, k: number, ratio: number, picture: (file: string) => string) => TemplateEffect | undefined;
/**
 * The words of the platform's and the author's layers as the text reader read them: every watermark, and every line
 * a platform or creator layer of its shot holds (shots dropped whole included). A re-make never shows them.
 */
export declare const droppedTexts: (e: Elements, m: Measure, text: TextTrack | undefined) => string[];
/**
 * A template with the reading carried into its shots. m: the measurement the template was made of; numbered: the one
 * the reading's shot numbers refer to (m, unless shots were cut in parts: each part then has its shot's elements, the
 * first part its effect, the last its motion that runs on). picture: the path the template keeps for a file describe
 * wrote. A shot with an effect of its own loses its preset: the engine cuts there, and a scene draws it.
 */
export declare const withReading: (t: Template, m: Measure, numbered: Measure, e: Elements, picture: (file: string) => string) => Template;
