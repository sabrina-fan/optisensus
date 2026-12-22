export interface SheetImage {
    /** What the label bar says. */
    readonly label: string;
    /** Where the picture came from, reported back to the caller. */
    readonly source: string;
    /** The picture's own pixel size. */
    readonly width: number;
    readonly height: number;
}
export type PlacedTile<T extends SheetImage = SheetImage> = T & {
    /** The label as it is drawn: shortened in the middle when it would not fit the label bar. */
    readonly text: string;
    /** Which band (group of tiles that starts on a new row) the tile belongs to. */
    readonly band: number;
    readonly row: number;
    readonly column: number;
    /** The cell's top-left corner on the sheet. */
    readonly x: number;
    readonly y: number;
};
export interface SheetCell {
    readonly width: number;
    /** Label bar plus picture box. */
    readonly height: number;
    readonly barHeight: number;
    readonly boxHeight: number;
    readonly fontSize: number;
}
export interface SheetLayout<T extends SheetImage = SheetImage> {
    readonly width: number;
    readonly height: number;
    readonly columns: number;
    readonly rows: number;
    readonly cell: SheetCell;
    readonly tiles: PlacedTile<T>[];
}
export declare const MAX_SHEET_WIDTH = 2048;
/** A lone picture is not blown up to the full sheet width. */
export declare const MAX_CELL_WIDTH = 640;
/** Below this a tile shows nothing worth looking at, so the column count stops here. */
export declare const MIN_CELL_WIDTH = 220;
/** Outer margin and the space between cells. */
export declare const GAP = 16;
/** A sheet that holds more than this is too tall to be an overview: split it. */
export declare const MAX_SHEET_IMAGES = 40;
/** With two or more bands (`--compare`) a band wraps after this many tiles. */
export declare const COMPARE_MAX_COLUMNS = 6;
/** Height / width of the picture box every cell shares: the median picture, so one odd one out is letterboxed. */
export declare const boxAspect: (images: readonly SheetImage[]) => number;
/** The size of one cell when the sheet has `columns` columns. */
export declare const cellFor: (columns: number, aspect: number) => SheetCell;
/**
 * The column count for `count` pictures in one group: the one whose sheet is closest to a slightly wide rectangle,
 * counting empty cells in the last row against it. Fewer columns win a tie.
 */
export declare const chooseColumns: (count: number, aspect: number) => number;
/**
 * `label` as it fits in `widthPx` at `fontPx`. A label that is too long keeps its start and its end and loses the
 * middle (`generated-hero-…-v3.png`), because the end of a file name is the part that tells files apart.
 */
export declare const fitLabel: (label: string, widthPx: number, fontPx: number) => string;
/**
 * Place the pictures. `bands` are groups that each start on a new row (`--compare`: the references, then the pages);
 * one band gets the column count that suits its size, several share the widest band's count up to
 * `COMPARE_MAX_COLUMNS`, so the shorter band simply has empty cells and picture N of one sits above picture N of the other.
 */
export declare const layoutSheet: <T extends SheetImage>(bands: readonly (readonly T[])[]) => SheetLayout<T>;
