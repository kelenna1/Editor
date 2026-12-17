import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Easing,
  Interactive,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const axisTicks = [100, 75, 50, 25, 0];
const numberFont = '"Cascadia Mono", Consolas, monospace';

type ChartBarProps = {
  readonly label: string;
  readonly value: number;
  readonly color: string;
  readonly style?: CSSProperties;
};

const ChartBarContent = ({ label, value, color, style }: ChartBarProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const amount = interpolate(frame, [0, fps], [0, value], {
    easing: Easing.bezier(0.25, 0.45, 0.2, 1),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const labelOpacity = interpolate(frame, [0, 0.2 * fps], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ position: "absolute", top: 0, bottom: 0, width: "20%", ...style }}>
      <div
        style={{
          position: "absolute",
          insetInline: "20%",
          bottom: 0,
          height: `${amount}%`,
          borderRadius: "12px 12px 0 0",
          backgroundColor: color,
          backgroundImage: "linear-gradient(180deg, #ffffff14, #ffffff00 72%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          insetInline: 0,
          bottom: `calc(${amount}% + 16px)`,
          textAlign: "center",
          fontFamily: numberFont,
          fontSize: 56,
          fontWeight: 700,
          lineHeight: 1,
          color: "#f0f7ee",
          opacity: labelOpacity,
        }}
      >
        {Math.round(amount)}
      </div>
      <div
        style={{
          position: "absolute",
          insetInline: 0,
          top: "calc(100% + 26px)",
          color: "#d0dfd5",
          textAlign: "center",
          fontSize: 46,
          fontWeight: 500,
          lineHeight: 1.1,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          opacity: labelOpacity,
        }}
      >
        {label}
      </div>
    </div>
  );
};

const ChartBar = Interactive.create({
  Component: ChartBarContent,
  layout: "none",
  schema: {
    label: { type: "string", description: "Category", default: "" },
    value: {
      type: "number",
      description: "Orders",
      min: 0,
      max: 100,
      integer: true,
      keyframable: false,
      hiddenFromList: false,
      default: 0,
    },
    color: { type: "color", description: "Bar color", default: "#67aa91" },
  },
});

export const AnimatedBarChart = () => {
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#101e1c",
        backgroundImage: "radial-gradient(ellipse at 94% 12%, #234037, transparent 65%)",
        color: "#f0f7ee",
        fontFamily: '"Segoe UI", Arial, sans-serif',
      }}
    >
      <header style={{ position: "absolute", top: 108, left: 144, right: 144 }}>
        <Interactive.Div
          name="Data note"
          style={{
            color: "#b9cec2",
            fontFamily: '"Cascadia Mono", Consolas, monospace',
            fontSize: 32,
            letterSpacing: 3,
            lineHeight: 1,
            textTransform: "uppercase",
          }}
        >
          Sample data
        </Interactive.Div>
        <Interactive.H1
          name="Chart title"
          style={{
            margin: "15px 0 0",
            color: "#f0f7ee",
            fontSize: 136,
            fontWeight: 600,
            letterSpacing: -7,
            lineHeight: 1.05,
          }}
        >
          Monthly orders
        </Interactive.H1>
      </header>

      <div style={{ position: "absolute", left: 244, right: 144, top: 386, height: 484 }}>
        {axisTicks.map((tick) => (
          <div
            key={tick}
            style={{
              position: "absolute",
              insetInline: 0,
              bottom: `${tick}%`,
              borderTop: tick === 0 ? "2px solid #82998d" : "2px solid #b9cec230",
            }}
          >
            <span
              style={{
                position: "absolute",
                right: "calc(100% + 24px)",
                translate: "0 -50%",
                color: "#aec3b8",
                fontFamily: numberFont,
                fontSize: 36,
                lineHeight: 1,
              }}
            >
              {tick}
            </span>
          </div>
        ))}
        <ChartBar
          name="January"
          from={0.4 * fps}
          label="Jan"
          value={32}
          color="#67aa91"
          style={{ left: "0%" }}
        />
        <ChartBar
          name="February"
          from={0.6 * fps}
          label="Feb"
          value={58}
          color="#67aa91"
          style={{ left: "20%" }}
        />
        <ChartBar
          name="March"
          from={0.8 * fps}
          label="Mar"
          value={46}
          color="#67aa91"
          style={{ left: "40%" }}
        />
        <ChartBar
          name="April"
          from={fps}
          label="Apr"
          value={74}
          color="#67aa91"
          style={{ left: "60%" }}
        />
        <ChartBar
          name="May"
          from={1.2 * fps}
          label="May"
          value={91}
          color="#d2f785"
          style={{ left: "80%" }}
        />
      </div>
    </AbsoluteFill>
  );
};
