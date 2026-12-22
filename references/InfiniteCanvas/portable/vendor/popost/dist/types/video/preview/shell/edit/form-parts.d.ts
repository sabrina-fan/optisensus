/**
 * Parts of the edit form: when an item is on (a segment span or a phrase span), the cues of a caption track, and a
 * segment (its length, the transition into it, its base).
 */
import type { ResolvedItem } from '../../../types';
import type { FormCtx } from './form';
import { type Path, type Target } from './source';
/** Segment, from and to; or, for an item placed on spoken words, the phrase and its lead and hold. */
export declare const whenSection: (ctx: FormCtx, at: Path, span: unknown, item: Pick<ResolvedItem, "start" | "end"> | undefined, title?: string) => HTMLElement;
/** Every cue of a caption track: its text and when it is on. The selected cue is marked and scrolled to. */
export declare const cuesSection: (ctx: FormCtx, target: Extract<Target, {
    kind: "track" | "cue";
}>) => HTMLElement;
/** A segment's length, the transition into it (not for the first), and its base. */
export declare const segmentSections: (ctx: FormCtx, target: Extract<Target, {
    kind: "segment";
}>) => HTMLElement[];
