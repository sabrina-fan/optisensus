/**
 * The texts a scene shows at the frame applied, read in the page: every element with text of its own, and whether a
 * viewer can see it now. The scene check compares two frames of a shot with these to find text that arrives too late
 * (scene/check.ts). Visible is meant as a person would say it, not as the browser lays it out: an element at a
 * quarter of its opacity, scaled to a speck, outside the canvas or cut off by a box that hides its overflow shows
 * nothing, though it has a box.
 */
import type { SceneText } from './contract';
/** Every element of the scene's body with text of its own, in document order, and whether it can be seen now. */
export declare const sceneTexts: (doc: Document) => SceneText[];
