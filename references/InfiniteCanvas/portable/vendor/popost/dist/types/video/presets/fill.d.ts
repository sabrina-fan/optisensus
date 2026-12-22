/**
 * Fills of shapes and colour bases: a flat colour or a gradient, as CSS, and one representative colour. Pure.
 */
import type { Fill, Gradient } from '../types';
export declare const isGradient: (f: Fill) => f is Gradient;
/** Default direction of a linear gradient, as in CSS: top to bottom. */
export declare const GRADIENT_ANGLE = 180;
/**
 * A gradient as a CSS image. linear: the angle as in CSS. radial: an ellipse centred in the box that reaches the
 * farthest corner, so stop 0 is the centre and stop 1 the corners.
 */
export declare const gradientCss: (g: Gradient) => string;
/** The CSS "background" value of a fill. */
export declare const fillCss: (f: Fill) => string;
/** One colour for a fill: the colour itself, or the gradient stop nearest the middle (the first of two equally near). */
export declare const fillColor: (f: Fill) => string;
