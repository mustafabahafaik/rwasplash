import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://rwasplash.vercel.app"),
  title: "RWASplash",
  description:
    "A NAV-priced savings vault for tokenized US T-bills on Stellar. Sign in with a passkey: no wallet, no XLM.",
  openGraph: {
    title: "RWASplash: put idle Treasuries to work",
    description: "A NAV-priced savings vault for tokenized US T-bills on Stellar (testnet demo).",
    url: "/",
    siteName: "RWASplash",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#FAF7F2",
  colorScheme: "light dark",
};

// Applies the saved theme before the first paint (light by default), so the page never flashes.
// Kept in step with ThemeToggle.tsx (same storage key).
// It also decides whether the opening intro plays (IntroLogo): first landing visit of the session, motion
// allowed. If the intro code never takes over (data-intro stays "1"), the page is shown after 5 s anyway.
const THEME_SCRIPT = `(function(){var d=document.documentElement,t="light";try{var s=localStorage.getItem("rwas-theme");if(s==="dark"||s==="light")t=s}catch(e){}d.setAttribute("data-theme",t);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="dark"?"#0E0B14":"#FAF7F2");try{if(location.pathname==="/"&&!matchMedia("(prefers-reduced-motion: reduce)").matches&&!sessionStorage.getItem("rwas-intro")){sessionStorage.setItem("rwas-intro","1");d.setAttribute("data-intro","1");setTimeout(function(){if(d.getAttribute("data-intro")==="1")d.removeAttribute("data-intro")},5000)}}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
