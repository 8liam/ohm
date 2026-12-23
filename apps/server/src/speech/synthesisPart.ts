import type { SpeechSynthesisWord } from "@t3tools/contracts/readAloud";

/**
 * MP3 audio, the words of the request text that the audio so far speaks, or the mono PCM that
 * MP3 was encoded from, starting `startSeconds` into the stream, for timing words it lacks.
 */
export type SpeechSynthesisPart =
  | Uint8Array
  | { readonly words: ReadonlyArray<SpeechSynthesisWord> }
  | {
      readonly pcm: Int16Array;
      readonly rate: number;
      readonly startSeconds: number;
      /** The request text this audio speaks, which word timing aligns it to. */
      readonly span: { readonly start: number; readonly end: number };
    };
