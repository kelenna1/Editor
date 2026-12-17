import React, { useId } from "react";
import type { AspectFitType, CaptionPositionType, CaptionStyleType, StylePreset } from "../types";

const ACCENT_SWATCHES = [
  { name: "Yellow", color: "#FACC15" },
  { name: "Green", color: "#4ADE80" },
  { name: "Blue", color: "#38BDF8" },
  { name: "Orange", color: "#FB923C" },
  { name: "Pink", color: "#F472B6" },
  { name: "White", color: "#FFFFFF" },
];
const CAPTION_STYLES: CaptionStyleType[] = ["pill", "pop", "minimal", "karaoke"];
const CAPTION_POSITIONS: { value: CaptionPositionType; label: string }[] = [
  { value: "center-low", label: "Mid" },
  { value: "lower-middle", label: "Low" },
  { value: "bottom", label: "Bottom" },
];

interface StyleControlsProps {
  style: StylePreset;
  onChange: (style: StylePreset) => void;
  framingNeedsRebuild?: boolean;
}

export function StyleControls({ style, onChange, framingNeedsRebuild }: StyleControlsProps) {
  const id = useId();
  const changeAccent = (color: string) => onChange({ ...style, accent_color: color, hook_bg_color: color });

  return (
    <div className="style-controls">
      <div>
        <span className="field-label" id={`${id}-animation`}>Caption animation</span>
        <div className="pill-row" role="group" aria-labelledby={`${id}-animation`}>
          {CAPTION_STYLES.map((captionStyle) => (
            <button
              key={captionStyle}
              type="button"
              className={`pill-btn ${style.caption_style === captionStyle ? "active" : ""}`}
              aria-pressed={style.caption_style === captionStyle}
              onClick={() => onChange({ ...style, caption_style: captionStyle })}
            >
              {captionStyle}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="field-label" id={`${id}-position`}>Caption position</span>
        <div className="pill-row" role="group" aria-labelledby={`${id}-position`}>
          {CAPTION_POSITIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className={`pill-btn ${style.caption_position === value ? "active" : ""}`}
              aria-pressed={style.caption_position === value}
              onClick={() => onChange({ ...style, caption_position: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="two-col">
        <div>
          <label className="field-label" htmlFor={`${id}-length`}>Words per caption</label>
          <select
            className="input"
            id={`${id}-length`}
            value={style.words_per_chunk}
            onChange={(e) => onChange({ ...style, words_per_chunk: Number(e.target.value) })}
          >
            <option value={2}>2 words</option>
            <option value={3}>3 words</option>
            <option value={4}>4 words</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-framing`} title={framingNeedsRebuild ? "Framing changes apply with the cut" : undefined}>
            Framing
          </label>
          <select
            className="input"
            id={`${id}-framing`}
            value={style.aspect_fit}
            onChange={(e) => onChange({ ...style, aspect_fit: e.target.value as AspectFitType })}
          >
            <option value="crop">Fill frame</option>
            <option value="fit">Fit inside</option>
          </select>
        </div>
      </div>

      <div>
        <span className="field-label" id={`${id}-accent`}>Accent color</span>
        <div className="swatch-row" role="group" aria-labelledby={`${id}-accent`}>
          {ACCENT_SWATCHES.map(({ name, color }) => (
            <button
              key={color}
              type="button"
              className={`swatch-btn ${style.accent_color.toUpperCase() === color ? "active" : ""}`}
              style={{ backgroundColor: color }}
              aria-label={`${name} accent`}
              aria-pressed={style.accent_color.toUpperCase() === color}
              onClick={() => changeAccent(color)}
            />
          ))}
          <input
            type="color"
            aria-label="Custom accent color"
            value={style.accent_color}
            onChange={(e) => changeAccent(e.target.value)}
            className="color-picker"
          />
        </div>
      </div>

      <div className="style-text-color">
        <label className="field-label" htmlFor={`${id}-text-color`}>Caption text color</label>
        <input
          id={`${id}-text-color`}
          type="color"
          className="color-picker"
          value={style.primary_color}
          onChange={(e) => onChange({ ...style, primary_color: e.target.value })}
        />
      </div>

      <label className="toggle-row">
        <input
          type="checkbox"
          checked={style.show_hook_banner}
          onChange={(e) => onChange({ ...style, show_hook_banner: e.target.checked })}
        />
        <span>Show opening hook banner</span>
      </label>
    </div>
  );
}
