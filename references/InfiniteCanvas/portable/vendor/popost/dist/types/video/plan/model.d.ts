/**
 * The model behind the plan step and the scene writer. The engine never holds a key or a vendor name: a Model is the
 * interface, and three variables of the runtime's environment name an OpenAI-compatible chat endpoint that implements it:
 *   POPOST_LLM_URL    the base URL, for example https://host/v1 ("/chat/completions" is added)
 *   POPOST_LLM_MODEL  the model name the endpoint expects
 *   POPOST_LLM_KEY    the key, sent as a Bearer token; it is never printed, and an error text that contains it is masked
 * POPOST_LLM_JSON=0 leaves out "response_format" for an endpoint that does not know it. POPOST_LLM_BODY is a JSON
 * object merged into every request, for what only some endpoints know, for example {"thinking":{"type":"disabled"}}
 * (a plan needs no reasoning pass: with it one answer took 5,763 output tokens and 38 s on the first real template).
 */
import type { Runtime } from '../../runtime';
export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}
/** A part of a message that carries pictures: text, or a picture as a data URL (data:image/jpeg;base64,...). */
export type ContentPart = {
    type: 'text';
    text: string;
} | {
    type: 'image_url';
    image_url: {
        url: string;
    };
};
/** A user message with pictures, for a model that reads them. */
export interface PictureMessage {
    role: 'user';
    content: ContentPart[];
}
export type Message = ChatMessage | PictureMessage;
export interface ModelUsage {
    input: number;
    output: number;
}
export interface ModelReply {
    text: string;
    usage?: ModelUsage;
}
export interface Model {
    /** A name for logs: the model, never the endpoint or the key. */
    name: string;
    ask(messages: Message[]): Promise<ModelReply>;
}
export interface HttpModelOptions {
    url: string;
    model: string;
    key?: string;
    /** Ask the endpoint for a JSON object (default true). */
    json?: boolean;
    temperature?: number;
    timeoutMs?: number;
    /** Merged into the request body last. */
    body?: Record<string, unknown>;
}
/** The model at an OpenAI-compatible endpoint, reached through rt.fetch. */
export declare const httpModel: (rt: Runtime, o: HttpModelOptions) => Model;
/** The model the three variables name, or undefined when the URL or the model name is missing. */
export declare const envModel: (rt: Runtime) => Model | undefined;
