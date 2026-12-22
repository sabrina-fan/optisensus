import type { Runtime } from '../../runtime';
import type { PriceItem, Wallet } from '../wallet';
import type { Speaker } from './index';
export interface HostedVoice {
    id: string;
    name: string;
    description: string;
    language: string;
    official: boolean;
    sampleUrl: string;
    defaultFor: 'male' | 'female' | null;
    cloneState: string;
}
export declare const hasHostedVoice: (rt: Runtime) => boolean;
export declare const hostedVoicePage: (rt: Runtime, scope?: string, page?: number) => Promise<{
    items: HostedVoice[];
    total: number;
}>;
export declare const selectHostedVoice: (rt: Runtime, selector?: string) => Promise<HostedVoice>;
export declare const quoteHostedVoice: (rt: Runtime, voiceId: string, text: string) => Promise<number>;
/**
 * The WAV at a signed link (a spoken line, a voice's sample), tried again after a failure on the way (paid-download.ts);
 * again: the last sentence of the error, what the user can do (a paid line says it is downloaded without a new charge).
 */
export declare const downloadVoiceAudio: (rt: Runtime, url: string, out: string, again?: string) => Promise<void>;
export declare const hostedOperationKey: (voiceId: string, text: string, speed: number, out: string) => string;
/** How many lines popost.ai speaks for one command at once (and how many it prices at once); the order is kept. */
export declare const VOICE_JOBS = 4;
/**
 * Speaks text into the WAV at out and returns the credits charged. The platform's word times go beside it, as
 * <out>.words.json { "words": [{ "text", "start", "end" }] } in seconds from the start of the WAV (speakLines reads
 * them); an answer without them removes an older file there, so a clip never keeps the words of another. A line this
 * machine already has in the same voice and speed (cache.ts) is written from there: nothing sent, nothing charged.
 */
export declare const hostedSpeech: (rt: Runtime, voice: HostedVoice, text: string, out: string, wallet: Wallet, speed?: number, operationPath?: string) => Promise<number>;
/** popost.ai's speaker: the voice looked up once per selector, every line quoted and paid within `wallet` (wallet.ts). */
export declare const hostedSpeaker: (rt: Runtime, wallet: Wallet) => Speaker;
/**
 * What speaking `lines` in `voice` at `speed` costs (free quotes, VOICE_JOBS at once), one item a line that has
 * words; a line this machine already has (cache.ts) costs nothing and says so.
 */
export declare const speechPrice: (rt: Runtime, lines: readonly string[], voice?: string, speed?: number) => Promise<PriceItem[]>;
