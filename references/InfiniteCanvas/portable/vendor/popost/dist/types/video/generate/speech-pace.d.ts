/**
 * How fast the speakers of a project's generated clips were heard to speak: the characters heard, divided by the
 * seconds they were spoken in (the stretches of speech, without the pauses between them). Read from what
 * speech-check kept beside each clip: the words in its speech receipt (<clip>.speech.json, "measured") and the
 * stretches in its observation (<clip>.speech-observed.json), else the receipt's own. The next clips of the same
 * speaker are sized by it (speech-budget.ts), so the estimate of a project corrects itself after its first clips.
 * A project has one video model and one voice per speaker, so "the same speaker of this project" stands for both. A
 * clip that was made again keeps counting until it is measured again: this is a rate, not a proof.
 */
import type { Runtime } from '../../runtime';
import type { MeasuredPace } from './speech-budget';
/** The paces heard in the project's speaking clips, one per speaker and script; [] when none was measured. */
export declare const measuredPaces: (rt: Runtime, dir: string) => Promise<MeasuredPace[]>;
