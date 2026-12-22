/**
 * The final video waits for measured speech. A speaking AI clip (a clip with a speech receipt that has its script,
 * generate/speech.ts) says its lines near, not in, the slots they were asked for; until speech-check has measured the
 * clip as it is now (sound/speech-check.ts, keptMeasurement), the captions, the mix and the checks of the cuts follow
 * the asked slots, and a cut can take words away unseen. So `popost video render` refuses a project that plays such a
 * clip unmeasured, naming the clips and the command that measures them; `--draft` renders it anyway as a draft that is
 * never delivered (render/record.ts keeps the mark; readback and compare say it is not deliverable). When nothing can
 * measure speech here (no account connected, no transcriber of the user's own), it is a warning instead, and the
 * render, the readback and the delivery notes say the captions and the cuts follow the asked slots.
 */
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
/** What the timing of the clips' speech rests on: measured for every speaking clip played, or the asked slots of some. */
export type SpeechTiming = 'measured' | 'asked-slots';
export interface SpeechGate {
    /** The speaking clips the project plays (project paths), and those of them without a measurement of the clip as it is now. */
    playing: string[];
    unmeasured: string[];
    timing: SpeechTiming;
    /** Something can measure them here (the user's own transcriber, or popost.ai's with a connected account). */
    canMeasure: boolean;
    /** The problem to report: an error when the clips can be measured, a warning when nothing here can; none when all are measured. */
    problem?: Problem;
}
/**
 * The speaking clips a project plays and whether each is measured; dir: the project directory (absolute), shown: as the
 * user typed it, for the commands the problem names.
 */
export declare const speechGate: (rt: Runtime, dir: string, shown?: string) => Promise<SpeechGate>;
