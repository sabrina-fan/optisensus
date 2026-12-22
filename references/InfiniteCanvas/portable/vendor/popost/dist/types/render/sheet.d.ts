import type { Runtime } from '../runtime';
import type { SheetImage, SheetLayout } from './sheet-layout';
/** A picture that is ready to draw: its bytes and the mime type its header says it has. */
export interface SheetPicture extends SheetImage {
    readonly mime: string;
    readonly data: Uint8Array;
}
export declare const SHEET_JPEG_QUALITY = 80;
/** The page of the sheet: absolutely positioned cells on a dark ground, no scripts, no external requests. */
export declare const sheetHtml: (layout: SheetLayout<SheetPicture>) => string;
/** The sheet as JPEG bytes, at exactly `layout.width` x `layout.height`. */
export declare const renderSheet: (rt: Runtime, layout: SheetLayout<SheetPicture>) => Promise<Uint8Array>;
