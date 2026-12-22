/** One thing a command will pay for. */
export interface PriceItem {
    kind: 'speech' | 'transcription' | 'music' | 'sound-analysis' | 'upscale';
    /** What it is, for the user: the line spoken, the sound transcribed, or the music described. */
    what: string;
    credits: number;
    /** Seconds of sound, for a transcription or a music track; of video, for a higher resolution. */
    seconds?: number;
}
/** The price a command printed instead of charging: { confirm: { credits, balance?, items }, next }, exit code 3. */
export interface PriceToAgree {
    credits: number;
    balance?: number;
    items: PriceItem[];
    /** The --max-credits the price is above, when it was given. */
    maxCredits?: number;
}
/** Nothing was made or charged: the user has to agree to the price first. */
export declare class PriceNotAgreed extends Error {
    readonly confirm: PriceToAgree;
    readonly next: string;
    name: string;
    constructor(confirm: PriceToAgree, next: string);
}
/** The exit code of a command that asks for the user's agreement to a price. */
export declare const CONFIRM_EXIT = 3;
/** The ceiling of a command (--max-credits after --confirm; 0 without), and what it has spent. */
export declare class Wallet {
    readonly max: number;
    spent: number;
    constructor(max: number);
    get left(): number;
    /** Throws, before anything is sent, when `credits` is more than what is left. what: the call, for the message. */
    check(credits: number, what: string): void;
    pay(credits: number): void;
    /**
     * check, then count `credits` as spent until settle says what was charged: calls that run side by side (lines spoken
     * four at a time) cannot pass the ceiling together, each having seen the same credits left.
     */
    reserve(credits: number, what: string): void;
    /** What a reserved call was charged in the end (0 when it failed before the platform spoke). */
    settle(reserved: number, charged: number): void;
    /**
     * Credits this command paid and the platform gave back (a clip paid when it was sent, then failed and was refunded):
     * the command may spend them again. What it spends net never passes max: the caller gives back only what it paid
     * itself and the platform refunded.
     */
    refund(credits: number): void;
}
/** A wallet that pays nothing: what a hosted call gets when its command confirmed no spending. */
export declare const NOTHING: () => Wallet;
