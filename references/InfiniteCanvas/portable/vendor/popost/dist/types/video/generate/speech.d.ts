import type { Runtime } from '../../runtime';
import { type DialogueSpeech, type TimedDialogue } from './dialogue';
/** Native speech keeps the model's own sound. A replacement voice must pass through an actual lip-sync tool. */
export interface PlainSpeech {
    mode: 'native' | 'lip-sync';
    text: string;
    speaker: string;
    audio?: string; /** A delivery the user asked for (speech-budget.ts). */
    pace?: 'slow' | number;
    paceAsked?: string;
}
/** What a request says of visible speech: one speaker's words (the first form), or timed lines with their language (dialogue.ts). */
export type VisibleSpeech = PlainSpeech | DialogueSpeech;
/** Speech as it is sent and recorded: the first form as written, or the lines with the times the program gave them. */
export type SentSpeech = PlainSpeech | TimedDialogue;
export declare const isVisibleSpeech: (value: unknown) => value is VisibleSpeech;
/** Who speaks in a clip, each once. */
export declare const speakersOf: (speech: VisibleSpeech | SentSpeech) => string[];
/** The final audio a lip-synced clip is made to (the first form only). */
export declare const speechAudio: (speech: VisibleSpeech | SentSpeech | undefined) => string | undefined;
export declare const speechPrompt: (speech: SentSpeech) => string;
export declare const finalizeSpeech: (rt: Runtime, clip: string, speech: SentSpeech, dir: string, destination?: string) => Promise<string | undefined>;
