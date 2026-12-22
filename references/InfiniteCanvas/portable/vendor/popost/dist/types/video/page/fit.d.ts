/**
 * What a scene looks like right now, read in the page after a frame was applied: how much room its content needs,
 * and the marked places (data-slot) whose text is not drawn whole. A text fits when its glyphs, the ink itself, stay
 * inside its element's box: the characters' boxes are narrowed to the ascent and descent of the glyphs drawn, measured
 * with the canvas API, so a tight line-height whose font box sticks out of the line does not count as overflow. A
 * text that fits its element can still be cut off by an element around it that hides what lies outside it (a card
 * with a height and overflow: hidden); that is reported too, naming the element and by how many pixels.
 */
import type { SceneCue, SceneFact } from './contract';
import type { StageNodes } from './dom';
/** The cues a scene declares: window.__popostScene.cues and the JSON of #popost-cues, by time. */
export declare const sceneCues: (doc: Document) => SceneCue[];
export declare const sceneFacts: (nodes: StageNodes, segment?: number) => SceneFact[];
