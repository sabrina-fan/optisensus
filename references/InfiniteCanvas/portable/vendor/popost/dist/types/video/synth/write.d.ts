/**
 * Writes a synthetic case to disk as a project directory: video.json plus the pictures it refers to, each made by
 * ffmpeg from a lavfi source. Nothing binary is stored in the repository.
 */
import type { Runtime } from '../../runtime';
import type { PictureRecipe, SynthCase } from './generate';
/**
 * Makes one picture. The hue shift gives many different pictures from few sources. Every picture is written as rgb24:
 * the gradients source draws rgba, and a picture with alpha shows what lies under it on the page.
 */
export declare const makePicture: (rt: Runtime, recipe: PictureRecipe, out: string, width: number, height: number) => Promise<void>;
/** video.json and its pictures. pictureScale shrinks the pictures (not the canvas) when the render will be scaled down anyway. */
export declare const writeCase: (rt: Runtime, c: SynthCase, dir: string, pictureScale?: number) => Promise<void>;
