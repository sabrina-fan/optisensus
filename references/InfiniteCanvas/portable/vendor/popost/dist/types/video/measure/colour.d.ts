export interface ColourResult {
    background: string;
    palette: {
        hex: string;
        share: number;
    }[];
}
/** sRGB (0..255) to CIE Lab (D65). */
export declare const toLab: (rgb: readonly number[]) => [number, number, number];
export declare const deltaE: (a: readonly number[], b: readonly number[]) => number;
export declare const hexToRgb: (hex: string) => [number, number, number];
export declare const measureColour: (frames: readonly Uint8Array[], w: number, h: number) => ColourResult;
