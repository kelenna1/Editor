import React, { useEffect, useMemo, useState } from "react";
import { Player, type CallbackListener, type PlayerRef } from "@remotion/player";
import { Maximize, Pause, Play, Scan, Volume2, VolumeX } from "lucide-react";
import { ShortFormVideo } from "../remotion/ShortFormVideo";
import { formatTime } from "../time";
import type { ShortFormVideoProps } from "../types";

interface StudioPreviewProps {
  input: ShortFormVideoProps;
  playerRef: React.RefObject<PlayerRef>;
  cutsDirty: boolean;
  onToggleSafeZones: () => void;
  onActiveSegment: (id: string | null) => void;
}

export function StudioPreview({ input, playerRef, cutsDirty, onToggleSafeZones, onActiveSegment }: StudioPreviewProps) {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const { durationInFrames, fps, width, height, timelineSegments, showSafeZones } = input;
  const lastFrame = durationInFrames - 1;
  const seconds = frame / fps;
  const duration = durationInFrames / fps;
  const playhead = lastFrame > 0 ? Math.min(100, frame / lastFrame * 100) : 0;
  const activeId = timelineSegments.find((segment) => (
    frame >= Math.round(segment.output_start * fps) && frame < Math.round(segment.output_end * fps)
  ))?.id ?? null;
  const video = useMemo(() => (
    <Player
      ref={playerRef}
      component={ShortFormVideo}
      inputProps={input}
      durationInFrames={durationInFrames}
      fps={fps}
      compositionWidth={width}
      compositionHeight={height}
      clickToPlay
      doubleClickToFullscreen
      spaceKeyToPlayOrPause
      loop
      volumePersistenceKey="editor-preview-volume"
      errorFallback={() => <div className="preview-error">Couldn’t play the preview. Apply the cut to rebuild it.</div>}
      style={{ width: "100%", height: "100%" }}
    />
  ), [durationInFrames, fps, height, input, playerRef, width]);

  useEffect(() => onActiveSegment(activeId), [activeId, onActiveSegment]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onFrame = ({ detail }: { detail: { frame: number } }) => setFrame(detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onMute: CallbackListener<"mutechange"> = ({ detail }) => setMuted(detail.isMuted);
    setMuted(player.isMuted());
    player.addEventListener("frameupdate", onFrame);
    player.addEventListener("seeked", onFrame);
    player.addEventListener("play", onPlay);
    player.addEventListener("pause", onPause);
    player.addEventListener("ended", onPause);
    player.addEventListener("mutechange", onMute);
    return () => {
      player.removeEventListener("frameupdate", onFrame);
      player.removeEventListener("seeked", onFrame);
      player.removeEventListener("play", onPlay);
      player.removeEventListener("pause", onPause);
      player.removeEventListener("ended", onPause);
      player.removeEventListener("mutechange", onMute);
    };
  }, [playerRef]);

  const toggleMute = () => {
    const player = playerRef.current;
    if (player?.isMuted()) player.unmute();
    else player?.mute();
  };

  return (
    <main className="preview-panel panel" aria-labelledby="preview-heading">
      <header className="pane-heading preview-heading">
        <div className="preview-title">
          <h2 id="preview-heading">Preview</h2>
          <span className="preview-format">9:16</span>
        </div>
        <button
          type="button"
          className="icon-btn safe-zones-btn"
          aria-pressed={showSafeZones}
          onClick={onToggleSafeZones}
          title="Toggle safe zones for social video"
        >
          <Scan size={16} aria-hidden="true" />
          <span>Safe zones</span>
        </button>
      </header>
      {cutsDirty ? <div className="preview-update-note" role="status">Preview updates after you apply the cut.</div> : null}
      <div className="preview-canvas">
        <div className="phone-frame">{video}</div>
      </div>
      <div className="transport">
        <div className="playback-row">
          <button
            type="button"
            className="icon-btn playback-toggle"
            onClick={(event) => playerRef.current?.toggle(event)}
            aria-label={playing ? "Pause preview" : "Play preview"}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause size={19} aria-hidden="true" /> : <Play size={19} aria-hidden="true" />}
          </button>
          <span className="playback-time">{formatTime(seconds)} <span>/ {formatTime(duration)}</span></span>
          <div className="playback-tools">
            <button type="button" className="icon-btn" onClick={toggleMute} aria-label={muted ? "Unmute preview" : "Mute preview"} title={muted ? "Unmute" : "Mute"}>
              {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
            </button>
            <button type="button" className="icon-btn" onClick={() => playerRef.current?.requestFullscreen()} aria-label="Fullscreen preview" title="Fullscreen">
              <Maximize size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="timeline">
          <div className="timeline-track" aria-hidden="true">
            {timelineSegments.map((segment, index) => (
              <span
                key={`${segment.id}-${index}`}
                className={`timeline-segment${segment.id === activeId ? " is-playing" : ""}`}
                style={{
                  left: `${segment.output_start / duration * 100}%`,
                  width: `${(segment.output_end - segment.output_start) / duration * 100}%`,
                }}
              />
            ))}
            <span className="timeline-playhead" style={{ left: `${playhead}%` }} />
          </div>
          <input
            className="timeline-range"
            type="range"
            aria-label="Seek preview"
            aria-valuetext={`${seconds.toFixed(1)} seconds`}
            min={0}
            max={lastFrame}
            step={1}
            value={frame}
            onChange={(event) => playerRef.current?.seekTo(Number(event.target.value))}
          />
        </div>
      </div>
    </main>
  );
}
