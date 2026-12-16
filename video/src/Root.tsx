import { Composition } from "remotion";
import { DATA, FPS } from "./data";
import { Video } from "./Video";

export const Root = () => (
  <Composition id="demo" component={Video} width={1920} height={1080} fps={FPS} durationInFrames={Math.round(DATA.duration * FPS)} />
);
