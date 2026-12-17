import React, { useMemo } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Caption } from "@remotion/captions";
import type { StylePreset, WordTimestamp } from "../types";

type CaptionWord = Caption & Pick<WordTimestamp, "id" | "emphasis">;

interface CaptionChunk {
  words: CaptionWord[];
  startMs: number;
  endMs: number;
}

function buildCaptionChunks(words: CaptionWord[], wordsPerChunk: number): CaptionChunk[] {
  if (!words.length) return [];
  const limit = Math.max(1, Math.min(6, wordsPerChunk || 3));
  const chunks: CaptionChunk[] = [];
  let buf: CaptionWord[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = buf[buf.length - 1];
    const gapMs = prev ? w.startMs - prev.endMs : 0;
    const prevEndsSentence = prev ? /[.!?]$/.test(prev.text) : false;

    if (buf.length >= limit || gapMs > 450 || prevEndsSentence) {
      chunks.push({
        words: buf,
        startMs: buf[0].startMs,
        endMs: buf[buf.length - 1].endMs,
      });
      buf = [w];
    } else {
      buf.push(w);
    }
  }

  if (buf.length) {
    chunks.push({
      words: buf,
      startMs: buf[0].startMs,
      endMs: buf[buf.length - 1].endMs,
    });
  }
  return chunks;
}

interface CaptionOverlayProps {
  captions: WordTimestamp[];
  style: StylePreset;
}

export const CaptionOverlay: React.FC<CaptionOverlayProps> = ({ captions, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frameAt = (ms: number) => Math.round((ms * fps) / 1000);

  const chunks = useMemo(() => {
    const words: CaptionWord[] = captions.map((word) => ({
      id: word.id,
      text: word.word,
      startMs: Math.round(word.start * 1000),
      endMs: Math.round(word.end * 1000),
      timestampMs: null,
      confidence: word.probability,
      emphasis: word.emphasis,
    }));
    return buildCaptionChunks(words, style.words_per_chunk);
  }, [captions, style.words_per_chunk]);

  const activeChunk = chunks.find((chunk, index) => {
    const next = chunks[index + 1];
    const nextStartFrame = next ? frameAt(next.startMs) : Infinity;
    const holdUntil = Math.min(frameAt(chunk.endMs + 220), nextStartFrame);
    return frame >= frameAt(chunk.startMs) && frame < holdUntil;
  });

  if (!activeChunk) return null;

  const activeWord = activeChunk.words.find((word, index) => {
    const start = frameAt(word.startMs);
    const end = Math.max(start + 1, Math.ceil((word.endMs * fps) / 1000));
    const next = activeChunk.words[index + 1];
    const nextStart = next ? frameAt(next.startMs) : Infinity;
    return frame >= start && frame < Math.min(end, nextStart);
  });
  const chunkStartFrame = frameAt(activeChunk.startMs);
  const popProgress = spring({
    frame: Math.max(0, frame - chunkStartFrame),
    fps,
    config: { damping: 14, stiffness: 260, mass: 0.6 },
  });

  const bottomOffset =
    style.caption_position === "bottom"
      ? 240
      : style.caption_position === "center-low"
      ? 470
      : 350;

  const scaleEntry = 0.88 + 0.12 * popProgress;

  return (
    <div
      style={{
        position: "absolute",
        left: 72,
        right: 72,
        bottom: bottomOffset,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        pointerEvents: "none",
        transform: `scale(${scaleEntry})`,
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: "12px 14px",
          padding: style.caption_style === "minimal" ? "16px 26px" : "10px 18px",
          borderRadius: 20,
          backgroundColor:
            style.caption_style === "minimal" || style.caption_style === "karaoke"
              ? style.background_color
              : "transparent",
          backdropFilter:
            style.caption_style === "minimal" || style.caption_style === "karaoke"
              ? "blur(8px)"
              : undefined,
          textAlign: "center",
          fontFamily: `${style.font_family}, Inter, sans-serif`,
        }}
      >
        {activeChunk.words.map((w) => {
          const isSpokenNow = w.id === activeWord?.id;
          const isAlreadySpoken = frame >= frameAt(w.startMs);

          let color = style.primary_color;
          let bg = "transparent";
          let wordScale = 1;
          let opacity = 1;
          let padding = "2px 6px";

          if (style.caption_style === "pill") {
            if (isSpokenNow) {
              bg = style.accent_color;
              color = "#09090B";
              wordScale = 1.09;
              padding = "6px 16px";
            } else if (w.emphasis) {
              color = style.accent_color;
            }
          } else if (style.caption_style === "pop") {
            if (isSpokenNow) {
              color = style.accent_color;
              wordScale = 1.15;
            } else if (w.emphasis) {
              color = style.accent_color;
              wordScale = 1.04;
            }
          } else if (style.caption_style === "minimal") {
            if (isSpokenNow || w.emphasis) {
              color = style.accent_color;
            }
          } else if (style.caption_style === "karaoke") {
            if (isAlreadySpoken) {
              color = style.accent_color;
            } else {
              opacity = 0.72;
            }
          }

          return (
            <span
              key={w.id}
              style={{
                display: "inline-block",
                fontSize: style.caption_style === "minimal" ? 48 : 60,
                fontWeight: style.caption_style === "minimal" ? 700 : 900,
                lineHeight: 1.15,
                letterSpacing: "-0.02em",
                textTransform: style.caption_style === "pop" || style.caption_style === "pill" ? "uppercase" : "none",
                color,
                backgroundColor: bg,
                borderRadius: 14,
                padding,
                opacity,
                transform: `scale(${wordScale})`,
                textShadow:
                  bg === "transparent"
                    ? "0 4px 0 rgba(0,0,0,0.85), 0 8px 22px rgba(0,0,0,0.75)"
                    : "none",
                WebkitTextStroke:
                  style.caption_style === "pop" ? "2.5px rgba(0,0,0,0.88)" : undefined,
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};
