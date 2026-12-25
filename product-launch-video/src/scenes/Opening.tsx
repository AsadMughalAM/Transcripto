import { AbsoluteFill } from "remotion";
import { AnimatedText } from "../components/AnimatedText";
import { ParticleField } from "../components/ParticleField";
import { ease, tween, useStage } from "../theme";

/** Waves of sound, which settle into lines as the words change. */
export function Opening() {
  const { t, pick, height } = useStage();
  const size = pick(132, 104);
  const leave = tween(t, 5.7, 6.5, ease.soft);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: 1 - leave, maskImage: `linear-gradient(transparent ${pick(24, 30)}%, black ${pick(42, 46)}%)` }}>
        <ParticleField time={t} flat={tween(t, 2.8, 4.3, ease.soft)} reveal={0.55 + 0.45 * tween(t, 0, 1.8, ease.soft)} />
      </AbsoluteFill>
      <AbsoluteFill style={{ top: height * pick(0.2, 0.24), transform: `scale(${1 + t * 0.006})` }}>
        <AnimatedText text={pick("Every Voice Has a Story.", "Every Voice\nHas a Story.")} size={size} from={0.2} to={2.65} align="center" style={{ position: "absolute", width: "100%" }} />
        <AnimatedText text={pick("Turn It Into Text.", "Turn It\nInto Text.")} size={size} from={3.05} to={5.4} align="center" style={{ position: "absolute", width: "100%" }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
