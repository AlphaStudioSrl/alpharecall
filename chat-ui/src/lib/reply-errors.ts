/**
 * The error a chat turn ends with when nothing came back: the stream closed
 * with no token and no final event, or /chat answered 200 with an empty
 * output. The thread shows it as "{name} non ha risposto." with Riprova.
 */
export const NO_REPLY_ERROR = "Chat reply failed (no answer)";

/**
 * The error a chat turn ends with when the stream broke after the answer had
 * started (a phone losing signal, a proxy or CDN resetting the connection, PHP
 * dying before [DONE]): the half answer stays on screen with the failed-reply
 * alert and Riprova, never as a finished reply.
 */
export const STREAM_CUT_ERROR = "Chat reply failed (stream cut)";
