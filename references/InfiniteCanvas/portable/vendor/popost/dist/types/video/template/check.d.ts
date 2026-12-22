import type { Runtime } from '../../runtime';
import { type RetargetPlan } from '../retarget/index';
import type { Problem } from '../types';
import type { TemplatePackage } from './types';
export declare const kindsOf: (s: unknown) => string[];
/** A path a fill gives a picture place of a scene: the shot, the place, the path as written, the scene, and its file in the project. */
export interface SlotPicture {
    k: number;
    slot: string;
    value: string;
    scene: string;
    file: string;
}
/**
 * The paths a fill gives the picture places of its scenes (data-slot on an <img>), with the file each names in the
 * project: like every path in a scene, it is relative to the scene file. Scenes that cannot be read are left out
 * (their own check says why), and so is a value that is an address (data:, https:) rather than a path.
 */
export declare const slotPictures: (rt: Runtime, fill: RetargetPlan, dir: string) => Promise<SlotPicture[]>;
/** The files of a shot's items (shotItemProblems checked their shape): there, of their kind, and how they sit in their boxes. */
/** A clip item against its shot, which it plays through (lengths: the shots' lengths, the template's by default): a warning when it runs out and its last frame holds. */
export declare const itemLength: (rt: Runtime, pkg: TemplatePackage, o: {
    at: string;
    name: string;
    file: string;
    k: number;
    from: number;
    speed: number;
    lengths?: number[];
    span?: [number, number];
}) => Promise<Problem[]>;
/**
 * Problems of a fill for a template. o.dir: the directory the fill's paths are relative to (the project directory, or
 * where the assets are); without it, files are not looked at. o.lengths: the shots' lengths when they are not the
 * template's (after the speech re-flow).
 */
export declare const checkFill: (rt: Runtime, pkg: TemplatePackage, fill: RetargetPlan, o?: {
    dir?: string;
    lengths?: number[];
}) => Promise<Problem[]>;
