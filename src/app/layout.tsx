import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/lib/auth";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import BottomNav from "@/components/BottomNav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// GoatCounter (privacy-friendly: no cookies → no consent banner needed).
// Set NEXT_PUBLIC_GOATCOUNTER_CODE to your GoatCounter site code, e.g. "tonlists"
// for https://tonlists.goatcounter.com — script stays hidden until it's set.
const goatCounterCode = process.env.NEXT_PUBLIC_GOATCOUNTER_CODE;

export const metadata: Metadata = {
  metadataBase: new URL("https://tonlists.netlify.app"),
  title: {
    default: "Tonlists — Buy & Sell Near You",
    template: "%s | Tonlists",
  },
  description:
    "Tonlists — list anything, find everything. Free classifieds: post your ads in minutes and chat instantly with buyers and sellers near you.",
  openGraph: {
    siteName: "Tonlists",
    type: "website",
    locale: "en_GB",
  },
  twitter: {
    card: "summary_large_image",
  },
  robots: { index: true, follow: true },
  // PWA (0025) on iOS: home-screen launches fullscreen like an app
  // (no Safari chrome) — without this the icon just opens a tab.
  // capable emits the standard `mobile-web-app-capable`; iOS has
  // historically read Apple's legacy name, so emit both.
  appleWebApp: {
    capable: true,
    title: "Tonlists",
    statusBarStyle: "default",
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

// PWA (0025): the browser/OS chrome colour when installed — matches
// the manifest's theme_color (emerald-600).
export const viewport: Viewport = {
  themeColor: "#059669",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* Netlify's injected badge script bails out when an element with
            this id already exists — keeps the free-plan "Powered by
            Netlify" floating badge from rendering. */}
        <div id="nl-hud-frame" hidden />
        {goatCounterCode ? (
          <script
            async
            data-goatcounter={`https://${goatCounterCode}.goatcounter.com/count`}
            src="//gc.zgo.at/count.js"
          />
        ) : null}
        <AuthProvider>
          <Header />
          {/* pb-bottom-nav: the fixed mobile bar needs clearance under the
              page. globals.css drops it (and the bar itself) on the ad-detail
              page, whose own contact bar owns the bottom. */}
          <main className="flex-1 flex flex-col pb-bottom-nav">{children}</main>
          <Footer />
          <BottomNav />
        </AuthProvider>
      </body>
    </html>
  );
}
