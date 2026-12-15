import { Composition, registerRoot } from "remotion";

import { CUTS, duration, Flow, FPS } from "./Flow";

registerRoot(() => (
  <>
    <Composition id="Flow" component={Flow} defaultProps={{ cut: "full" as const }} durationInFrames={duration(CUTS.full)} fps={FPS} width={1920} height={1080} />
    <Composition id="Short" component={Flow} defaultProps={{ cut: "short" as const }} durationInFrames={duration(CUTS.short)} fps={FPS} width={1920} height={1080} />
  </>
));
