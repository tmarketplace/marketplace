import { ImageResponse } from "next/og";

// Branded share preview: shown whenever someone pastes a Tonlists link into
// WhatsApp, X, Facebook, Slack, etc. Statically generated at build time.
export const alt = "Tonlists — Buy & Sell Near You";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #047857 0%, #059669 55%, #10b981 100%)",
          color: "#ffffff",
          padding: 80,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 24,
          }}
        >
          <div
            style={{
              fontSize: 120,
              fontWeight: 700,
              letterSpacing: -4,
            }}
          >
            Tonlists
          </div>
        </div>
        <div
          style={{
            fontSize: 44,
            marginTop: 16,
            opacity: 0.95,
          }}
        >
          Buy &amp; Sell Near You
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 44,
            padding: "16px 40px",
            borderRadius: 999,
            background: "rgba(255,255,255,0.16)",
            border: "2px solid rgba(255,255,255,0.35)",
            fontSize: 30,
          }}
        >
          Free classifieds · Post in minutes · Chat instantly
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
