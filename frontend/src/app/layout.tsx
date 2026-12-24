import { Heart } from "lucide-react";
import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Naskh_Arabic, Noto_Nastaliq_Urdu } from "next/font/google";
import Link from "next/link";
import { ThemedToaster, ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Not preloaded: browsers fetch these only when a transcript uses the script.
const nastaliq = Noto_Nastaliq_Urdu({
  variable: "--font-nastaliq",
  subsets: ["arabic"],
  preload: false,
});
const naskh = Noto_Naskh_Arabic({
  variable: "--font-naskh",
  subsets: ["arabic"],
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "Transcripto AI", template: "%s · Transcripto AI" },
  description: "Turn audio and video into text, in the language that was spoken.",
  // Transcript links are private to whoever holds them.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// Runs before the first paint: the saved choice, or else the system setting.
const THEME_SCRIPT = `try{var t=localStorage.getItem("transcripto:theme")}catch(e){}
document.documentElement.classList.toggle("dark",t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches)`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Browser extensions such as Grammarly add attributes here before React loads.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${nastaliq.variable} ${naskh.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body suppressHydrationWarning className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 h-14 border-b bg-background">
          <div className="flex h-full items-center justify-between px-4 sm:px-6">
            <Link
              href="/"
              className="flex items-center gap-2.5 rounded-md text-[15px] font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <svg viewBox="0 0 32 32" className="size-6" aria-hidden="true">
                <rect width="32" height="32" rx="8" className="fill-primary" />
                <path
                  d="M8 13v6M13 9v14M18 12v8M23 14.5v3"
                  className="stroke-primary-foreground"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
              Transcripto AI
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <main className="flex flex-1 flex-col px-4 sm:px-6">{children}</main>
        <footer className="h-11 border-t text-center text-sm leading-[calc(2.75rem-1px)] text-muted-foreground">
          Made with{" "}
          <Heart
            role="img"
            aria-label="love"
            className="inline size-4 -translate-y-px fill-red-500 text-red-500"
          />{" "}
          by <span className="font-medium text-foreground">Asad Ali</span>
        </footer>
        <ThemedToaster />
      </body>
    </html>
  );
}
