/**
 * What retarget needs to know of the footage of a plan, read from the files (retarget itself reads none): each footage
 * file's own frame rate and length ("in": "continue" counts on them), and what each clip made with speech says, in
 * seconds of the clip (runs.ts holds the shots that sound it to it). The words come from what was heard in this very
 * clip: popost video speech-check's measurement in its receipt (sound/speech-check.ts, keptMeasurement), else an
 * observation of its speech (replication/speech-observed.ts); without either, from the slots its lines were asked for
 * (<clip>.speech.json, lines[].at / to). A receipt with neither lines nor a measurement says nothing about when the
 * clip speaks, and a clip measured silent says nothing: neither is held. Its lines as the build reads them
 * (project/said.ts) go with them: the shots that sound a clip take their lengths from them (speech-lengths.ts).
 */
import type { Runtime } from '../../runtime';
import type { RetargetPlan } from './index';
import type { ClipSpeech, FootageClock } from './runs';
import type { SaidClip } from '../timeline/follow';
/** The clocks of the plan's footage files, what its speaking clips say, and which files are AI-generated clips (files in dir). */
export declare const clipFacts: (rt: Runtime, dir: string, plan: RetargetPlan) => Promise<{
    footage: Record<string, FootageClock>;
    clipSpeech: Record<string, ClipSpeech>;
    said?: Record<string, SaidClip>;
    nativeClips?: string[];
}>;
