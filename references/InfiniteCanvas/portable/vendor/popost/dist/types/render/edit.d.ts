import type { EditFormat, EditPlan } from '../images/edit-plan';
import type { Runtime } from '../runtime';
export interface EditSource {
    readonly mime: string;
    readonly data: Uint8Array;
}
export interface EditOutput {
    readonly format: EditFormat;
    /** 1-100, for JPEG and WebP. */
    readonly quality: number;
    /** A CSS colour painted under the picture, or `null` to keep transparency. */
    readonly background: string | null;
}
export interface EditResult {
    readonly bytes: Uint8Array;
    readonly plan: EditPlan;
    readonly source: {
        readonly width: number;
        readonly height: number;
    };
}
/**
 * Decode `source`, ask `plan` what to do with a picture of that size, and return the encoded result. `plan` may throw a
 * `ValueError` (a crop outside the picture, a result that is too large): nothing is drawn then.
 */
export declare const editPicture: (rt: Runtime, source: EditSource, plan: (width: number, height: number) => EditPlan, output: EditOutput) => Promise<EditResult>;
