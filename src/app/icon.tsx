import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 32,
          height: 32,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 7,
          border: "1px solid #8a6a3a",
          backgroundColor: "#05070d",
          backgroundImage: "radial-gradient(circle at 50% 92%, rgba(255,123,41,0.75), rgba(5,7,13,0) 62%)",
        }}
      >
        <svg width="28" height="28" viewBox="0 0 28 28">
          <path d="M14 3 23 18.5 14 14 5 18.5z" fill="#f5d08a" />
          <path d="M14 17.5v7.5M9.8 20v3.2M18.2 20v3.2" stroke="#ff8533" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
