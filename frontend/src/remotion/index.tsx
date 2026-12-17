import React from "react";
import { Composition, registerRoot } from "remotion";
import { AnimatedBarChart } from "./AnimatedBarChart";
import { ShortFormVideo } from "./ShortFormVideo";
import type { ShortFormVideoProps } from "../types";

const defaultProps: ShortFormVideoProps = {
  videoSrc: "",
  durationInFrames: 300,
  fps: 30,
  width: 1080,
  height: 1920,
  hookTitle: "",
  timelineSegments: [],
  captions: [],
  showSafeZones: false,
  style: {
    id: "punchy-creator",
    name: "Punchy Creator",
    description: "",
    pause_threshold: 0.35,
    pad_before: 0.05,
    pad_after: 0.07,
    caption_style: "pill",
    font_family: "Montserrat",
    primary_color: "#FFFFFF",
    accent_color: "#FACC15",
    background_color: "rgba(15, 23, 42, 0.82)",
    caption_position: "lower-middle",
    words_per_chunk: 3,
    zoom_scale: 1.12,
    punch_in_mode: "regular",
    director_notes: "",
    show_hook_banner: true,
    hook_bg_color: "#FACC15",
    hook_text_color: "#09090B",
    aspect_fit: "crop",
  },
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ShortFormVideo"
        component={ShortFormVideo as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={300}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultProps as unknown as Record<string, unknown>}
        calculateMetadata={({ props }) => {
          const typed = props as unknown as ShortFormVideoProps;
          return {
            durationInFrames: Math.max(1, typed.durationInFrames || 300),
            fps: typed.fps || 30,
            width: typed.width || 1080,
            height: typed.height || 1920,
          };
        }}
      />
      <Composition
        id="AnimatedBarChart"
        component={AnimatedBarChart}
        durationInFrames={180}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  );
};

registerRoot(RemotionRoot);
