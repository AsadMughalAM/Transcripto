import { Composition } from "remotion";
import { DURATION, FPS } from "./timing";
import { Video } from "./Video";

export const Root = () => (
  <>
    <Composition id="Launch" component={Video} durationInFrames={DURATION} fps={FPS} width={1920} height={1080} />
    <Composition id="LaunchVertical" component={Video} durationInFrames={DURATION} fps={FPS} width={1080} height={1920} />
  </>
);
