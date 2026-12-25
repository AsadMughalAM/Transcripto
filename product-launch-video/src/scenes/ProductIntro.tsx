import { AbsoluteFill } from "remotion";
import { AnimatedText } from "../components/AnimatedText";
import { Logo } from "../components/Logo";
import { ease, tween, useStage, C } from "../theme";

export function ProductIntro() {
  const { t, pick, height } = useStage();
  const leave = tween(t, 5.2, 5.6, ease.in);
  const mark = pick(104, 112);
  return (
    <AbsoluteFill style={{ top: height * pick(0.085, 0.13), alignItems: "center", textAlign: "center" }}>
      <div style={{ opacity: 1 - leave, transform: `translateY(${-leave * 30}px)`, height: mark }}>
        <Logo size={mark} t={t + 0.1} />
      </div>
      <AnimatedText text={pick("Meet Transcripto AI", "Meet\nTranscripto AI")} size={pick(112, 116)} from={0.2} to={5.15} align="center" style={{ marginTop: 26 }} />
      <AnimatedText text={pick("Your audio and video, transformed into text.", "Your audio and video,\ntransformed into text.")} size={pick(38, 44)} weight={400} color={C.muted} from={0.65} to={5.15} stagger={0.03} align="center" style={{ marginTop: 22 }} />
    </AbsoluteFill>
  );
}
