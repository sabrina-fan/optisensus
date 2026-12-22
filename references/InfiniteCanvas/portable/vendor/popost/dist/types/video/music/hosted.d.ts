import type { Runtime } from '../../runtime';
import { type MusicQuote } from '../hosted-api';
import type { PriceItem, Wallet } from '../wallet';
/** Generated music needs a connected account; the music plan decides whether a video has a generated bed (music/plan.ts). */
export declare const musicEnabled: (rt: Runtime) => boolean;
/**
 * What the platform makes: a track of at least 3 s from a prompt of at most 2000 characters. Its longest track is the
 * platform's to say (the quote's maxTrackSeconds; a longer request is refused with details.maxSeconds); 180 s is what
 * it said last and is used only in words when it says nothing.
 */
export declare const MIN_SECONDS = 3;
export declare const KNOWN_MAX_SECONDS = 180;
export declare const PROMPT_MAX = 2000;
/** The fade-out of a track cut to the video's length, in seconds (the mix fades the end of a video's sound over the same). */
export declare const TRACK_FADE_SECONDS = 1;
/** The length to ask for: the video's, rounded up to a whole second, at least MIN_SECONDS (the platform says the most). */
export declare const musicSeconds: (seconds: number) => number;
/**
 * Seconds more than the video that an order asks for when they cost no more: a generator priced by the track takes the
 * length from the prompt in words and can deliver a few seconds less than asked, while a generator priced by the
 * second delivers the length asked and is asked for exactly that.
 */
export declare const MARGIN_SECONDS = 4;
/** A file shorter than the video by more than this (seconds) is short: MP3 frames and rounding stay well below it. */
export declare const SHORT_TOLERANCE = 0.25;
export interface MusicOrder {
    prompt: string;
    /** Whole seconds, at least MIN_SECONDS (musicSeconds). */
    seconds: number;
    /** With sung or spoken voices; default instrumental, which is what lies under a voice-over. */
    vocals: boolean;
    /** The MP3 to write, an absolute path. */
    out: string;
    /** The video's length in seconds: a longer track is cut to it with a fade-out (it does not change the order). */
    fit?: number;
    /** Send the order and return while the track is being made (pending); the same order later picks it up. */
    noWait?: boolean;
}
/** The prompt was refused: it has to be written again, without names. */
export declare class MusicRejected extends Error {
    readonly suggestion: string | null;
    name: string;
    constructor(suggestion: string | null);
}
/** The length asked for is longer than the longest track popost.ai makes (maxSeconds, the platform's own number). */
export declare class MusicTooLong extends Error {
    readonly seconds: number;
    readonly maxSeconds: number;
    name: string;
    constructor(seconds: number, maxSeconds: number);
}
/** The generator is switched off or down (the platform's 503 with UPSTREAM_ERROR on the quote): asked once, never again in a loop. */
export declare class MusicUnavailable extends Error {
    name: string;
    constructor();
}
/**
 * The quote of a length, held to the platform's maximum: a length over the tier's longest track, or one the platform
 * refuses with its maximum (INVALID_REQUEST, details.maxSeconds), is MusicTooLong; a 503 is MusicUnavailable.
 */
export declare const quoteOrder: (rt: Runtime, seconds: number) => Promise<MusicQuote>;
export declare const UNAVAILABLE = "popost.ai could not make the music (its generator is not available now); nothing was charged. Run the same command again later.";
/**
 * The length an order of `seconds` asks for, with its quote: `seconds` plus MARGIN_SECONDS (at most the tier's longest
 * track) when the two quotes cost the same credits, else `seconds`. A platform that refuses the longer length asks for
 * `seconds`. The order's key stays that of `seconds` (orderKey), so a changed quote never makes a second order.
 */
export declare const orderLength: (rt: Runtime, seconds: number) => Promise<{
    seconds: number;
    quote: MusicQuote;
}>;
/** What this order costs (free quotes), as a line of the command's price; nothing when its track was paid for already. */
export declare const musicPrice: (rt: Runtime, o: MusicOrder) => Promise<PriceItem[]>;
/**
 * Cuts a track longer than the video to the video's length, with a fade-out of TRACK_FADE_SECONDS (a third of the
 * length at most), in place; returns the length the track had, or undefined when it was not longer (or cannot be
 * read here, and is kept as it came).
 */
export declare const fitTrack: (rt: Runtime, file: string, seconds: number) => Promise<{
    seconds: number;
    fadeOut: number;
} | undefined>;
/**
 * seconds: the length of the file written, as measured (null while it is pending, or when it cannot be read here).
 * track: the track as it came, when it was longer and was cut here (its length and the fade). short: the file is
 * shorter than the video (MusicOrder.fit, else seconds) by `missing` seconds, the end of the video would be silent.
 */
export interface MadeMusic {
    seconds: number | null;
    chargedCredits: number;
    /** The track was paid for by an earlier run. */
    kept?: true;
    track?: {
        seconds: number;
        fadeOut: number;
    };
    short?: {
        seconds: number;
        missing: number;
    };
    /** noWait: the order was sent (and paid for) and the track is still being made; job is its id on the platform. */
    pending?: true;
    job?: string;
}
/**
 * The track of this order in o.out. Paid for before: the file that is there, or the same track downloaded again, for
 * nothing. Otherwise it is quoted, held against what is left in `wallet`, made, waited for and downloaded; with
 * o.noWait a track still being made once the order is sent comes back pending, and the same order later picks it up.
 */
export declare const makeMusic: (rt: Runtime, o: MusicOrder, wallet: Wallet) => Promise<MadeMusic>;
