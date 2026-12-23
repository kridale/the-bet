import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "THE BET — SpaceX, G-WAGON under versus THE CLAW over. Strike $150.68. Loser pays dinner at Antoinetta.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function SideCard({ role, name, color }: { role: string; name: string; color: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 262,
        padding: "16px 22px 14px",
        border: `2px solid ${color}`,
        borderRadius: 16,
        backgroundColor: "rgba(5,7,13,0.72)",
      }}
    >
      <div style={{ display: "flex", color, fontFamily: "Barlow", fontSize: 21, letterSpacing: 5 }}>{role}</div>
      <div style={{ display: "flex", fontSize: 58, lineHeight: 1, marginTop: 4 }}>{name}</div>
    </div>
  );
}

export default async function OgImage() {
  const [photo, condensed, body] = await Promise.all([
    readFile(path.join(process.cwd(), "public/images/booster-og.jpg")),
    readFile(path.join(process.cwd(), "node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff")),
    readFile(path.join(process.cwd(), "node_modules/@fontsource/barlow/files/barlow-latin-600-normal.woff")),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: "#05070d",
          color: "#f6f3ee",
          fontFamily: "Barlow Condensed",
        }}
      >
        <img
          src={`data:image/jpeg;base64,${photo.toString("base64")}`}
          width={1200}
          height={630}
          alt=""
          style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630 }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 1200,
            height: 630,
            display: "flex",
            backgroundImage: "linear-gradient(90deg, rgba(5,7,13,0.94) 0%, rgba(5,7,13,0.8) 36%, rgba(5,7,13,0.28) 56%, rgba(5,7,13,0) 70%)",
          }}
        />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", width: 680, height: 630, padding: "50px 0 48px 60px" }}>
          <div style={{ display: "flex", color: "#f5d08a", fontFamily: "Barlow", fontSize: 25, letterSpacing: 6 }}>THE BET · 19 NOV 2027</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 212, lineHeight: 0.84, letterSpacing: -5, marginLeft: -6 }}>SPACEX</div>
            <div style={{ display: "flex", fontSize: 50, lineHeight: 1, letterSpacing: 1, marginTop: 14 }}>
              <span style={{ color: "#8ee9ff" }}>G-WAGON</span>
              <span style={{ margin: "0 14px" }}>vs</span>
              <span style={{ color: "#ffb07a" }}>THE CLAW</span>
            </div>
          </div>
          <div style={{ display: "flex", gap: 18 }}>
            <SideCard role="UNDER" name="G-WAGON" color="#38d9ff" />
            <SideCard role="OVER" name="THE CLAW" color="#ff8533" />
          </div>
          <div style={{ display: "flex", alignItems: "center", fontFamily: "Barlow", fontSize: 27 }}>
            <span>Strike $150.68</span>
            <span style={{ width: 2, height: 26, margin: "0 18px", backgroundColor: "rgba(232,184,109,0.6)" }} />
            <span style={{ color: "#f5d08a" }}>Loser pays dinner at Antoinetta</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Barlow Condensed", data: condensed, weight: 700, style: "normal" },
        { name: "Barlow", data: body, weight: 600, style: "normal" },
      ],
    }
  );
}
