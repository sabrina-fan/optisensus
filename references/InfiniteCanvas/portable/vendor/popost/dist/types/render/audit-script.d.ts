/**
 * The machine audit that runs inside the page for one canvas root (port of `render_html.AUDIT_JS`): overflow and clipping
 * checks, broken images, unloaded fonts. It returns facts and issues; it never decides what to promote. The issue texts
 * come in with the argument (`arg.messages`, by issue code) in the language of the invocation (`auditMessages`).
 * Shipped as text because it runs in the browser, not in Node. Page scripts are off in the render context, which also stops
 * DOM collections from calling back into script (`NodeList.forEach`, `FontFaceSet.forEach`): iterate real arrays instead.
 */
export declare const AUDIT_SCRIPT: string;
