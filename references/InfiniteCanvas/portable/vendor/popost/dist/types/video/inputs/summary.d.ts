import type { PromptPolicy } from '../prompt-lang';
import type { Gathered, ShownClip, ShownVoice } from './collect';
import type { DisplayText } from './record';
/** The script most of a text is written in: enough to tell whether it can be the user's language. */
export declare const scriptOf: (text: string) => "han" | "kana" | "hangul" | "cyrillic" | "arabic" | "latin";
/**
 * Whether a text sent in English needs a version in the user's language beside it: never for an English user; for any
 * other language unless the text is already written in that language's own script.
 */
export declare const needsDisplay: (text: string, lang: string | undefined, policy: PromptPolicy) => boolean;
/** Whether a text is plainly not in the user's language: written in another script than that language uses. */
export declare const otherScript: (text: string, lang: string | undefined) => boolean;
/** A text as the user is shown it: `display` first when there is one, `sent` always; displayMissing: a version in the user's language is owed. */
export interface ShownText {
    sent: string;
    display?: string;
    displayMissing?: true;
}
export declare const textHash: (text: string) => string;
/** The version in the user's language of a sent text: the stored one while it renders this very text in this language. */
export declare const shownText: (sent: string, lang: string | undefined, policy: PromptPolicy, stored: DisplayText | undefined, script?: boolean) => ShownText;
export interface SummaryItem extends Omit<ShownClip, 'prompt'> {
    prompt: ShownText;
    confirmed: boolean;
}
export interface SummaryVoice extends Omit<ShownVoice, 'lines'> {
    lines: string[];
    script: ShownText;
    confirmed: boolean;
}
export interface Summary {
    version: 1;
    lang?: string;
    policy: PromptPolicy;
    model?: string;
    products: (Gathered['products'][number] & {
        confirmed: boolean;
    })[];
    /** The facts of the product the user did not state, in one line, to correct or agree to. */
    inferred?: string;
    cast: (Gathered['cast'][number] & {
        confirmed: boolean;
    })[];
    anchor?: Gathered['anchor'];
    sittings?: Gathered['sittings'];
    items: SummaryItem[];
    kept: string[];
    voices: SummaryVoice[];
    totals: {
        clips: number;
        pictures: number;
        seconds: number;
        credits: number;
        unpriced: number;
        balance?: number;
    };
    sheets: string[];
    /** The keys whose text in the user's language is still owed. */
    displayMissing: string[];
    notes: string[];
}
export declare const summarize: (g: Gathered, o: {
    lang?: string;
    display?: Readonly<Record<string, DisplayText>>;
    confirmed?: Readonly<Record<string, string>>;
    items: Readonly<Record<string, string>>;
    inferred?: string;
    sheets: string[];
}) => Summary;
/** The summary with the display texts as they are stored now (after `inputs translate`). */
export declare const withDisplay: (s: Summary, display: Readonly<Record<string, DisplayText>>) => Summary;
/** The summary as text for the agent's message. */
export declare const summaryText: (s: Summary) => string;
