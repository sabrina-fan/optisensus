/**
 * Rotation between two pictures from their gradient-orientation histograms: turning a picture shifts the histogram
 * by the angle, whatever the scale or position. Used to tell a spin from the other transitions. The answer is in
 * -45..45 degrees for pictures whose edges are mostly horizontal and vertical (their histogram repeats every 90
 * degrees), so a quarter turn reads as none; the frames on the way to it do not.
 */
/**
 * Turn of picture b against picture a in degrees (positive: clockwise on screen), or 0 when either picture has too
 * few edges or the best shift is not clearly better than none.
 */
export declare const rotationBetween: (a: ArrayLike<number>, b: ArrayLike<number>, w: number, h: number) => number;
