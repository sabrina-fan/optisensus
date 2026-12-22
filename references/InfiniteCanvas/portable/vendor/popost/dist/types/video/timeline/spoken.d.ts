/**
 * Every word heard in the video, on the timeline: the tokens of the audio tracks whose material names a words file
 * (timeline/words.ts), and the words measured in the clips that are heard (popost video speech-check wrote them into
 * <clip>.speech.json; compile/words.ts reads them by material id): the footage of a segment, a video track, a bed.
 * A word at t seconds of a clip shown from source frame `in` at `speed` is on frame start + (t - in / clipFps) / speed
 * * fps. Check holds the captions against it (project/check-caption.ts). Pure and DOM-free.
 */
import type { FootageInfo, Project, WordsInfo } from '../types';
import { type Timeline } from './spans';
import { type PlacedToken, type TrackWords } from './words';
/** The words heard in the video, in time order. A word heard twice at one place (a base under its own bed) is kept once. */
export declare const spokenTokens: (project: Project, tl: Timeline, tracks: readonly TrackWords[], table: Readonly<Record<string, WordsInfo>>, footage: Readonly<Record<string, FootageInfo>>) => PlacedToken[];
