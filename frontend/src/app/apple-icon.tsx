import { ImageResponse } from "next/og";

export const runtime = "edge";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          background: "#2563eb",
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "36px",
        }}
      >
        <div
          style={{
            color: "white",
            fontSize: 80,
            fontWeight: 800,
            fontFamily: "sans-serif",
            letterSpacing: "-3px",
          }}
        >
          ML
        </div>
      </div>
    ),
    { ...size }
  );
}
