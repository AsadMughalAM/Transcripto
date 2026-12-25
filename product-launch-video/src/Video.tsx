import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { Benefits } from "./scenes/Benefits";
import { Opening } from "./scenes/Opening";
import { Outro } from "./scenes/Outro";
import { ProductIntro } from "./scenes/ProductIntro";
import { Results } from "./scenes/Results";
import { Transcription } from "./scenes/Transcription";
import { UploadDemo } from "./scenes/UploadDemo";
import { C } from "./theme";
import { DURATION, f, SCENES as S } from "./timing";

export function Video() {
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Sequence durationInFrames={f(6.6)}><Opening /></Sequence>
      <Sequence from={f(S.intro)} durationInFrames={f(S.speech + 0.25 - S.intro)}><UploadDemo /></Sequence>
      <Sequence from={f(S.intro)} durationInFrames={f(S.upload - S.intro)}><ProductIntro /></Sequence>
      <Sequence from={f(S.speech)} durationInFrames={f(S.results + 0.1 - S.speech)}><Transcription /></Sequence>
      <Sequence from={f(S.results)} durationInFrames={f(S.benefits + 0.25 - S.results)}><Results /></Sequence>
      <Sequence from={f(S.benefits)} durationInFrames={f(S.outro - S.benefits + 0.25)}><Benefits /></Sequence>
      <Sequence from={f(S.outro)} durationInFrames={DURATION - f(S.outro)}><Outro /></Sequence>
      <Audio src={staticFile("audio/music.m4a")} volume={0.75} />
      <Audio src={staticFile("audio/sfx.m4a")} volume={0.85} />
    </AbsoluteFill>
  );
}
