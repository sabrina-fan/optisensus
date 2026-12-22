/**
 * --confirm --max-credits N of the `popost video` commands that may pay popost.ai (transcript, describe, readback,
 * retarget --speak, template fill --speak, plan --voice, voice speak, music make, upscale make; materials and generate for clips and pictures),
 * as images are paid: the price first (free quotes), then the user's agreement, then the work within N. N is what is
 * left of the one budget the user agreed to for the whole video; every paid command prints chargedCredits.
 */
import type { OptionSpec, ParsedArgs } from '../../args';
import type { Runtime } from '../../runtime';
import { Wallet, type PriceItem } from '../wallet';
export declare const CREDIT_OPTIONS: readonly OptionSpec[];
export declare const OVER = "This costs more than --max-credits, what is left of the agreed budget; nothing was charged. Show the user the credits (and the balance), and run the same command again with --confirm --max-credits N (N at least the credits) only once they agree to more.";
/** The ceiling of a command: --max-credits after --confirm; undefined without --confirm. Checks the two go together. */
export declare const ceilingOf: (args: ParsedArgs) => number | undefined;
/**
 * The wallet of a command that will ask for `items`. Nothing to pay: a wallet of --max-credits (0 without --confirm).
 * Else, in this order: a balance known to be short is INSUFFICIENT_CREDITS; without --confirm, or above --max-credits,
 * PriceNotAgreed (exit code 3, nothing charged). Nothing has been made then.
 */
export declare const walletFor: (rt: Runtime, args: ParsedArgs, items: readonly PriceItem[]) => Promise<Wallet>;
