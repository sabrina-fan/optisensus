import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
export declare const PRODUCT_FILE = "production/product.json";
/** Where product init puts the user's pictures in the project. */
export declare const PRODUCT_DIR = "assets/product";
export type FactSource = 'user' | 'picture' | 'usage';
export declare const FACT_SOURCES: readonly FactSource[];
/** One fact of the product: what holds, and where it comes from. quote: the user's own words, for from "user". */
export interface Fact {
    value: string;
    from: FactSource;
    quote?: string;
}
/** Who looked at the picture that is sent and found no person's face in it. */
export interface FaceLook {
    none: true;
    by: 'agent' | 'user';
    note?: string;
    at?: string;
}
/**
 * A picture of the product as it is sent: the user's file, or a crop of it (original: the user's file and its hash;
 * crop: the rectangle taken from it, in its pixels). also: what else is in it (a hand, a screen), never taken from it.
 * face: who looked and found no person's face in the picture that is sent; without it the picture is not sent.
 */
export interface ProductPicture {
    file: string;
    sha256: string;
    also?: string;
    original?: {
        file: string;
        sha256: string;
    };
    crop?: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
    face?: FaceLook;
}
/** A still composed from a real picture (the picture placed on a ground or in a hand, its product pixels unchanged): the first frame of a clip that starts on the product. */
export interface ProductStill {
    file: string;
    sha256: string;
    made: string;
}
/** The facts every product has, in the order the block says them; material and parts may be left out. */
export declare const REQUIRED_FACTS: readonly ["what", "label", "shape", "size", "sizeAnchor", "colour", "use", "quantity"];
export declare const OPTIONAL_FACTS: readonly ["material", "parts"];
export declare const FACTS: readonly ["what", "label", "shape", "size", "sizeAnchor", "colour", "use", "quantity", "material", "parts"];
export type FactKey = (typeof FACTS)[number];
/** What each fact says, for the skeleton, the messages and the line shown to the user. */
export declare const FACT_HELP: Readonly<Record<FactKey, string>>;
export interface Product {
    id: string;
    /** The words a request calls it by (its name, its kind): a request that says one of them shows it. */
    names: string[];
    pictures: ProductPicture[];
    stills?: ProductStill[];
    /** What must be the same in every frame, each said as what is there ("the long cone tip stays on, uncapped"). */
    constant: string[];
    what: Fact;
    label: Fact;
    shape: Fact;
    size: Fact;
    sizeAnchor: Fact;
    colour: Fact;
    use: Fact;
    quantity: Fact;
    material?: Fact;
    parts?: Fact;
}
/** by "user": the user's answer, quoted. by "unattended": nobody could be asked; who authorised going on, and it is said at delivery. */
export interface Confirmation {
    by: 'user' | 'unattended';
    quote: string;
    facts: string;
    at: string;
}
export interface ProductSheet {
    version: 1;
    products: Product[];
    confirmation?: Confirmation;
}
/** The label of a product nothing is printed on. */
export declare const NO_LABEL = "none";
/** An inferred fact: one the user did not state. */
export interface Inferred {
    product: string;
    fact: FactKey;
    value: string;
    from: FactSource;
}
/** The facts of a sheet the user did not state, in the order they are written. */
export declare const inferredFacts: (sheet: ProductSheet) => Inferred[];
/** The hash a confirmation is bound to: the inferred facts as they stand. */
export declare const inferredHash: (sheet: ProductSheet) => string;
/** "confirmed": nothing inferred, or the user answered for these very facts; "unattended": recorded as going on without the user; "open": to ask. */
export declare const confirmationOf: (sheet: ProductSheet) => "confirmed" | "unattended" | "open";
/** The one line the user is shown with the plan and its cost: what was inferred, to correct or agree to. */
export declare const confirmLine: (sheet: ProductSheet) => string;
/**
 * What the product is, as every request that shows it says it: built from the sheet alone, so the same sheet gives
 * the same text, byte for byte, in every clip. Stated as what is there, never as a list of things to avoid.
 */
export declare const productBody: (p: Product) => string;
/**
 * The product block of one request: where the product's pictures are among the request's reference pictures
 * (indexes, from 1), then the body. Without pictures (a clip that starts from a frame takes no references) the
 * product is the one in the first frame.
 */
export declare const productBlock: (p: Product, indexes: readonly number[]) => string;
export declare const FACE_FIX = "Open the picture. No person's face in it: popost video product crop <project> --picture <file> --no-face-confirmed agent. A face in it (a screenshot of someone holding the product): popost video product crop <project> --picture <file> --box x,y,width,height --no-face-confirmed agent, with a box that holds the whole product and leaves the face out; a picture in which the two cannot be separated is not used, and the user is asked for another. When you cannot look at pictures, ask the user and record their answer with --no-face-confirmed user.";
export interface LoadedSheet {
    sheet?: ProductSheet;
    problems: Problem[];
}
/** The sheet of a project with what is wrong with it; no sheet and no problems when the project has none. */
export declare const readProductSheet: (rt: Runtime, dir: string) => Promise<LoadedSheet>;
/** The skeleton of a product for the pictures the user gave. */
export declare const skeleton: (id: string, pictures: ProductPicture[]) => Product;
