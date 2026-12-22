/**
 * Where a zoom or a pan of a reference shot goes: the part of the picture the camera ends on, as a box of the canvas,
 * so that a capture plan's zoom or a scene's camera can aim at the same part of the frame. Read from the measured
 * camera (measure/camera.ts): a keyframed move (a scale between two values around a focus point) or a steady rate (the
 * scale grows as 1 + zoom x seconds about the centre while the picture travels pan x canvas per second). Cautious:
 * nothing unless the camera clearly moved (a tenth of the frame or more) and was read with confidence.
 */
import type { Box, ShotMeasure } from '../types';
export interface CameraAim {
    /**
     * 'end': a push-in or a pan; box is what the camera ends on, in the canvas of the shot's first frame (a pan's box
     * lies partly outside 0..1: beyond the first frame). 'start': a pull-out; box is what it starts on, in the canvas of
     * its last frame, where it ends showing everything.
     */
    at: 'end' | 'start';
    box: Box;
}
export declare const cameraAim: (s: ShotMeasure, fps: number) => CameraAim | undefined;
/** In words, for shots/NN.md and TEMPLATE.md: "ends on [0.45, 0.18, 0.4, 0.4] of its first frame". */
export declare const aimText: (a: CameraAim) => string;
