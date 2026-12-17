import React from "react";
import { AbsoluteFill, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { ShortFormVideoProps } from "../types";
import { CaptionOverlay } from "./CaptionOverlay";

export const ShortFormVideo: React.FC<ShortFormVideoProps> = ({
  videoSrc,
  style,
  hookTitle,
  timelineSegments,
  captions,
  showSafeZones,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentTime = frame / fps;

  // Determine active segment zoom with smooth 6-frame ease-in at segment start
  const activeSegment = timelineSegments.find(
    (s) => frame >= Math.round(s.output_start * fps) && frame < Math.round(s.output_end * fps)
  );

  let zoom = 1.0;
  if (activeSegment && activeSegment.zoom > 1.0) {
    const segStartFrame = Math.round(activeSegment.output_start * fps);
    const localFrame = Math.max(0, frame - segStartFrame);
    zoom = interpolate(localFrame, [0, 6], [1.0, activeSegment.zoom], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  }

  // Hook banner appears for the opening ~3.4 seconds
  const hookVisible = Boolean(style.show_hook_banner && hookTitle.trim() && currentTime <= 3.5);
  const hookSpring = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 210, mass: 0.7 },
  });
  const hookOpacity =
    currentTime > 3.1
      ? interpolate(currentTime, [3.1, 3.5], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : 1;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000000", overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          transform: `scale(${zoom})`,
          transformOrigin: "center 42%",
        }}
      >
        {videoSrc ? (
          <OffthreadVideo
            src={videoSrc}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        ) : null}
      </AbsoluteFill>

      {/* Subtle bottom gradient for caption legibility */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: "42%",
          background: "linear-gradient(to top, rgba(0,0,0,0.68) 0%, rgba(0,0,0,0.22) 55%, rgba(0,0,0,0) 100%)",
          pointerEvents: "none",
        }}
      />

      {/* Top Hook Title Card */}
      {hookVisible ? (
        <div
          style={{
            position: "absolute",
            top: 175,
            left: 84,
            right: 84,
            display: "flex",
            justifyContent: "center",
            opacity: hookOpacity,
            transform: `translateY(${(1 - hookSpring) * -28}px) scale(${0.92 + 0.08 * hookSpring})`,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              backgroundColor: style.hook_bg_color,
              color: style.hook_text_color,
              fontFamily: `${style.font_family}, Montserrat, sans-serif`,
              fontWeight: 900,
              fontSize: 44,
              lineHeight: 1.15,
              padding: "16px 28px",
              borderRadius: 18,
              textAlign: "center",
              boxShadow: "0 14px 36px rgba(0,0,0,0.45)",
              letterSpacing: "-0.02em",
            }}
          >
            {hookTitle}
          </div>
        </div>
      ) : null}

      {/* Animated Word-by-Word Captions */}
      <CaptionOverlay captions={captions} style={style} />

      {/* Optional TikTok/Reels/Shorts Safe-Zone Overlay (Preview only) */}
      {showSafeZones ? (
        <AbsoluteFill style={{ pointerEvents: "none" }}>
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: 150,
              borderBottom: "2px dashed rgba(56, 189, 248, 0.45)",
              backgroundColor: "rgba(56, 189, 248, 0.06)",
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: 220,
              borderTop: "2px dashed rgba(56, 189, 248, 0.45)",
              backgroundColor: "rgba(56, 189, 248, 0.06)",
            }}
          />
          <div
            style={{
              position: "absolute",
              right: 0,
              top: 520,
              bottom: 220,
              width: 140,
              borderLeft: "2px dashed rgba(250, 204, 21, 0.35)",
              backgroundColor: "rgba(250, 204, 21, 0.05)",
            }}
          />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
