import type { Runtime } from '../../runtime';
import { type WordTime } from '../hosted-api';
import { ToolError } from '../tool';
import { type PriceItem, type Wallet } from '../wallet';
import type { RawTranscript, Transcriber } from './types';
/** A connected account transcribes with popost.ai. */
export declare const hasHostedTranscription: (rt: Runtime) => boolean;
/**
 * The platform's words as a recogniser gives them (speech/types.ts): a word that does not start with a CJK character
 * starts with a space, which marks a new word (toFrames joins Latin pieces without one); punctuation on its own joins
 * the word before it; a word without a confidence has 1.
 */
export declare const rawTranscriptOf: (language: string, words: readonly WordTime[]) => RawTranscript;
/** What the platform transcribes: at most this long and this large. */
export declare const MAX_SECONDS: number;
export declare const MAX_BYTES: number;
export declare const POLL_MS = 3000;
/** How long to wait before the next read after a failed one, or undefined when the failure is final. */
export declare const waitAfter: (e: unknown, failures: number) => number | undefined;
/**
 * The run of a job was sent and its answer never came (asked again a few times, submit-retry.ts): whether it was taken
 * is unknown, and the same sound sent again finds the job by its key, so trying again pays nothing twice.
 */
export declare class TranscriptionOutcomeUnknown extends ToolError {
}
/**
 * A failure of a transcription by popost.ai that passes by itself, so that the same sound tried again a little later
 * may go through: no answer (a dropped or reset connection, a timeout), a gateway's or the platform's 5xx, a rate
 * limit, an upload to storage that failed, a run whose outcome stayed unknown. Never one that would cost twice: the
 * job of a sound is found again by its key, and nothing is charged before its run (a failed job is refunded). A failed
 * job, a refusal and the user's own transcriber's failure are not such failures.
 */
export declare const passesBy: (e: unknown) => boolean;
/**
 * The job of this sound, finished: a job made before is waited for or read back (not charged again); a new one is
 * uploaded and run within `remaining`. charged: the credits of a job run by this call.
 */
/** Failed jobs a call steps past (each a free create, nothing uploaded) before it gives up on the sound. */
export declare const FAILED_LINKS = 5;
export declare const FAILED = "The popost.ai transcription failed; run the same command again to start a new one.";
/** The popost.ai transcriber of a connected account (undefined without one); it pays within `wallet`. */
export declare const hostedTranscriber: (rt: Runtime, wallet?: Wallet) => Transcriber | undefined;
/** The sound of a video as the transcribers hear it, priced for popost.ai (free); sound false: there is none. */
export declare const quoteVideoSpeech: (rt: Runtime, video: string, kept?: (wav: Uint8Array, fps: number) => Promise<boolean>) => Promise<{
    sound: boolean;
    seconds: number;
    credits: number;
    kept?: true;
}>;
/** What transcribing a video's sound with popost.ai costs, as a line of a command's price; none without sound or when kept. */
export declare const transcriptionPrice: (rt: Runtime, video: string, what: string, kept?: (wav: Uint8Array, fps: number) => Promise<boolean>) => Promise<PriceItem[]>;
