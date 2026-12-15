import type { Metadata, Viewport } from "next";
import { Italiana, JetBrains_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

// Display: Italiana (thin, high contrast), for headings and the logo word. One weight.
const display = Italiana({
  variable: "--font-display-face",
  subsets: ["latin"],
  weight: "400",
});

// Body, buttons and forms: General Sans by the Indian Type Foundry (Fontshare, ITF Free Font License),
// self-hosted from app/fonts. Only the two weights the site uses.
const generalSans = localFont({
  variable: "--font-sans-face",
  src: [
    { path: "./fonts/gs-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/gs-500.woff2", weight: "500", style: "normal" },
  ],
  fallback: ["ui-sans-serif", "system-ui", "Segoe UI", "Arial", "sans-serif"],
});

// Numbers, balances, addresses and contract ids. Not on the landing, so not preloaded.
const mono = JetBrains_Mono({
  variable: "--font-mono-face",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL("https://rwasplash.vercel.app"),
  title: "RWASplash",
  description:
    "Deposit USDC and earn tokenized US T-bill returns on Stellar. Sign in with a passkey: no wallet, no seed phrase, no XLM.",
  openGraph: {
    title: "RWASplash: Treasury yield for your dollars",
    description: "Tokenized T-bill savings for USDC holders on Stellar (testnet demo).",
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
// And it marks html[data-wallet] when a wallet is remembered (same key as lib/wallet.ts), so /app does
// not flash its guest view before the stored address is read.
const THEME_SCRIPT = `(function(){var d=document.documentElement,t="light";try{var s=localStorage.getItem("rwas-theme");if(s==="dark"||s==="light")t=s}catch(e){}d.setAttribute("data-theme",t);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="dark"?"#0E0B14":"#FAF7F2");try{if(location.pathname==="/"&&!matchMedia("(prefers-reduced-motion: reduce)").matches&&!sessionStorage.getItem("rwas-intro")){sessionStorage.setItem("rwas-intro","1");d.setAttribute("data-intro","1");setTimeout(function(){if(d.getAttribute("data-intro")==="1")d.removeAttribute("data-intro")},5000)}}catch(e){}try{if(localStorage.getItem("rwasplash.wallet.address"))d.setAttribute("data-wallet","")}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${display.variable} ${generalSans.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
