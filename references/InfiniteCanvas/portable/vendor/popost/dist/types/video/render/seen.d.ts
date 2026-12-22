/**
 * Whether every part of a render was looked at, from the record of renders and reviews (render/record.ts). A render's
 * shots and transitions each have the state of their picture (render/units.ts); each `popost video look` on a render
 * marks the states of the units its pictures showed as seen. A unit is seen when a look ever showed its state: a
 * render after a fix leaves only the shots the fix redrew unseen, never all of them again, and a render at another
 * scale is the same picture. A worst shot of a compare is seen when a look after that compare showed a moment its look
 * command shows (the look marks it on that compare): a sheet of the whole shot does not stand for the full-size look
 * at where it differs most. Nothing here can tell whether a picture written was opened: the record says what the
 * looks drew, and the agent opens what they drew.
 */
import type { PictureUnit } from './units';
import type { CompareEntry, RenderEntry, WorstShot } from './record';
/** A unit of a recorded render: always with a state (a render that kept no keys gives each unit one of its own). */
export interface RecordedUnit extends PictureUnit {
    state: string;
}
/** The record as review needs it. */
export interface SeenRecord {
    compares: readonly CompareEntry[];
    seen?: Readonly<Record<string, number>>;
}
export interface SeenState {
    /** The render's units whose state no look showed. */
    unseen: RecordedUnit[];
    /** The worst shots of the last compare of the render's state that no look showed since that compare. */
    worstUnseen: WorstShot[];
    /** In a project compared before: whether this state of the project was compared. Absent when it never was. */
    compared?: boolean;
    /** The last compare of this state, when there is one. */
    last?: CompareEntry;
}
/** The units a render entry has (with their states), or none for a render recorded before units were. */
export declare const unitsOfEntry: (r: RenderEntry) => RecordedUnit[];
/** The windows of a render entry that show a cast person and name no subject (render/window-units.ts). */
export declare const unplacedOf: (r: RenderEntry) => string[];
/** The seen map with these states marked at seq, the oldest let go above SEEN_KEEP. */
export declare const withSeen: (seen: Readonly<Record<string, number>> | undefined, states: readonly string[], seq: number) => Record<string, number>;
/**
 * The worst shots of a compare that a look at these frames of a render shows: one of the moments its look command
 * shows, give or take a frame (the seconds are rounded to a hundredth).
 */
export declare const worstShown: (worst: readonly WorstShot[], fps: number, frames: readonly number[]) => number[];
/** The last compare of a render's state of the project. */
export declare const lastCompareOf: (compares: readonly CompareEntry[], render: Pick<RenderEntry, "picture">) => CompareEntry | undefined;
/** What is left to look at in a render; undefined for a render recorded without its units. */
export declare const seenState: (record: SeenRecord, render: RenderEntry) => SeenState | undefined;
/** "2 shots and 1 transition", "1 shot, 1 transition and 2 windows that show a person". */
export declare const unitsWord: (units: readonly Pick<PictureUnit, "kind">[]) => string;
/** The sentences of next that say what is left: the unseen units with the look that covers them, the worst shots with theirs, the compare. */
export declare const leftSentences: (s: SeenState, o: {
    unseenLook: string;
    windowLook?: string;
    compare?: string;
    unplaced?: readonly string[];
}) => string[];
