/**
 * The contract of a template (slots.json): one slot per shot (which fills it accepts; for footage, how much the clip
 * must supply), one per beat (how many characters fit; what the source said or showed there), and the optional
 * voice and colours.
 */
import { type Beat } from '../describe/beats';
import type { Transcript } from '../speech/types';
import type { TextTrack } from '../text/types';
import { type Capacity, type FillKind, type Slots, type SourceKind, type Template } from './types';
/**
 * What a shot accepts: footage, a picture or a colour always (the structure holds with any of them; the first in the
 * list is closest to the source), a card only in a shot long enough to read one, and a scene, which draws the whole
 * shot whatever filled it in the source, last.
 */
export declare const acceptsOf: (source: SourceKind, frames: number, fps: number) => FillKind[];
/** What the source said or showed in each beat, and how sure the readers were (src/describe/beats.ts Beat). */
type SourceBeat = Pick<Beat, 'text' | 'confidence'>;
export declare const slotsOf: (tpl: Template, capacity: Capacity | undefined, o?: {
    text?: TextTrack;
    transcript?: Transcript;
    card?: Slots["card"];
    beats?: SourceBeat[];
    words?: string[][];
    bar?: string[];
}) => Slots;
export {};
