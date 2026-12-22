import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import { type LoadedSheet, type Product, type ProductSheet } from './sheet';
/** What the model of the clips takes, when the generator says (popost video generate --models). */
export interface ReferenceLimits {
    model?: string;
    maxReferenceImages?: number;
    frames?: boolean; /** The clip lengths the model makes, in seconds. */
    seconds?: {
        least?: number;
        longest: number;
    };
}
/** The fields of a material request the product rules read. */
export interface ProductRequest {
    file?: string;
    prompt?: string;
    seconds?: number;
    products?: string[];
    images?: string[];
    cast?: string[];
    firstFrame?: string;
    lastFrame?: string;
    continues?: string;
}
export interface ProductPolicy {
    loaded: LoadedSheet;
    /** The limits of the model in use; undefined when they could not be read (unread says why). */
    limits?: ReferenceLimits;
    unread?: string;
    /** How many identity pictures a role of the cast brings (0 for a role defined in the prompt alone). */
    castPictures?: (role: string) => number;
    /** True when the list is about to be paid for: inferred facts the user has not confirmed then stop it. */
    paying?: boolean;
    /** materials --check: a project without a sheet whose list reads like a product is in it is told so (advice, as the check gives). */
    hint?: boolean;
}
/** Whether a text says one of the product's names: whole words for Latin letters (a plural counts), anywhere for other scripts. */
export declare const mentions: (text: string, p: Product) => string | undefined;
/** The products a request shows, in the order it lists them; [] when it lists none or the sheet does not have them. */
export declare const shownProducts: (sheet: ProductSheet | undefined, r: ProductRequest) => Product[];
/** What a clip that shows a product was sent with: kept beside the clip, for the product check and the delivery notes. */
export interface ProductReceipt {
    version: 1;
    products: {
        id: string;
        pictures: {
            file: string;
            sha256: string;
        }[];
        references: number[];
        block: string;
    }[];
    /** True for a clip that started from a frame: the pictures could not go with it, the product was in its first frame. */
    fromFrame?: true;
}
export declare const receiptFile: (clip: string) => string;
/**
 * A request as it is sent: with every picture of the products it shows among its reference pictures and their blocks
 * after its own words. A clip made from frames keeps its frames and gets the block alone. undefined: it shows none.
 */
export declare const withProducts: <R extends ProductRequest & {
    prompt: string;
}>(r: R, sheet: ProductSheet | undefined) => {
    request: R;
    receipt: ProductReceipt;
} | undefined;
/** From this length on, a clip that handles the product in several actions is asked whether each could be its own clip. */
export declare const LONG_PRODUCT_CLIP = 10;
/**
 * What is wrong with a list of requests as to the product. No sheet: a request that names products is refused, and a
 * list that reads like a product is in it is told so once.
 * With a sheet: its own problems, the confirmation of what was inferred, and each request's declaration, references
 * and frames.
 */
export declare const productRequestProblems: (rt: Runtime, requests: readonly unknown[], dir: string, policy: ProductPolicy) => Promise<Problem[]>;
/** How many identity pictures each role of the project's cast brings to a clip: 1 once its picture is there, else 0. */
export declare const castPictureCount: (rt: Runtime, dir: string) => Promise<(role: string) => number>;
