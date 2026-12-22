/** Classes of a pixel of the mask; 0: the two pictures are alike there and the frame is like them. */
export declare const OLD = 1;
export declare const NEW = 2;
/** mixed: how far the pixels that are one of the two pictures stand from the nearer one, as a share of the way between them (a mix of both: up to 0.5). */
export interface RevealMask {
    mask: Uint8Array;
    total: number;
    fresh: number;
    foreign: number;
    mixed: number;
}
/** Frame f against the old picture a and the new one b (rgb24 of one size). */
export declare const revealMask: (f: Uint8Array, a: Uint8Array, b: Uint8Array) => RevealMask;
/**
 * The region among the new pixels: their largest connected part (pixels within JOIN of each other) that lies within two pixels of the region
 * of the frame after (later: the frames are read from the last one back, since the region ends as the whole picture and
 * begins as a few pixels). Other new pixels (a caption that appears meanwhile) are left out of the mask. The mask is
 * changed in place; the number of pixels of the region is returned, 0 when nothing continues the later region.
 */
export declare const keepRegion: (mask: Uint8Array, w: number, h: number, later?: Uint8Array) => number;
/** The share of the pixels that change by more than FAR between two frames. */
export declare const changedShare: (a: Uint8Array, b: Uint8Array) => number;
export interface Head {
    box: [number, number, number, number];
    neck: [number, number];
    pixels: Uint8Array;
}
export type EdgeShape = 'straight' | 'wedge' | 'circle' | 'irregular';
export interface FrameShape {
    shape: EdgeShape;
    fit: number;
    /** straight and wedge: where the edge or the tip travels, degrees on screen (0 right, 90 down). */
    angle?: number;
    /** circle: its centre in pixels (it may lie outside the frame), and whether the new picture is inside it. */
    centre?: [number, number];
    grows?: boolean;
    /** wedge: its opening in degrees. */
    spread?: number;
}
export interface FrameReading {
    shape: FrameShape;
    head?: Head;
    front: [number, number];
    edge: [number, number];
    box: [number, number, number, number];
}
/** One frame's region: its shape, its head when it has one, its front and the middle of its edge (pixels). */
export declare const readRegion: (mask: Uint8Array, w: number, h: number, origin: [number, number]) => FrameReading | undefined;
