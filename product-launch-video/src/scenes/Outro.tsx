import { AbsoluteFill } from "remotion";
import { AnimatedText } from "../components/AnimatedText";
import { Logo } from "../components/Logo";
import { ParticleField } from "../components/ParticleField";
import { C, ease, mix, tween, URL_TEXT, useStage } from "../theme";

export function Outro() {
  const { t, pick, height } = useStage();
  const mark = pick(132, 150);
  // Keep the points clear of the words.
  const clear = mix(pick(30, 40), pick(66, 56), tween(t, 1.5, 2.5, ease.soft));
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ maskImage: `linear-gradient(transparent ${clear}%, black ${clear + 20}%)`, opacity: 0.75 * tween(t, -0.4, 0.6, ease.soft) * (1 - 0.35 * tween(t, 2, 3)) }}>
        <ParticleField time={t + 3} flat={tween(t, 0.7, 2.1, ease.soft)} reveal={1} />
      </AbsoluteFill>
      <AnimatedText
        text={pick("Give Your Recordings\na Voice on Paper.", "Give Your\nRecordings a\nVoice on Paper.")}
        size={pick(124, 122)} from={-0.05} to={1.65} stagger={0.05} align="center"
        style={{ position: "absolute", width: "100%", top: height * pick(0.24, 0.26) }}
      />
      {t >= 2 && (
        <AbsoluteFill style={{ alignItems: "center", top: height * pick(0.15, 0.24) }}>
          <Logo size={mark} t={t - 2} />
          <AnimatedText text={pick("Transcripto AI", "Transcripto AI")} size={pick(136, 138)} from={2.1} align="center" style={{ marginTop: 30 }} />
          <AnimatedText text="Try It Today." size={pick(52, 60)} weight={500} from={2.6} align="center" style={{ marginTop: 30 }} />
          <AnimatedText text={URL_TEXT} size={pick(40, 46)} weight={500} color={C.brand} from={2.8} align="center" style={{ marginTop: 14 }} />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
