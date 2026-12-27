import type { Metadata, Viewport } from "next";
import { Geist_Mono, Instrument_Sans } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import "./globals.css";
import "./app.css";
import "./workspace.css";
import "./experience.css";
import "./plan.css";
import "./welcome.css";
import "./graph.css";
import "./opensource.css";
import "./designs.css";

const instrument = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mind — Think in systems. Build with clarity.",
  description:
    "Turn ideas into structured architectures, engineering blueprints, and implementation-ready context. One workspace for thinking through the systems you build.",
  applicationName: "Mind",
  openGraph: {
    title: "Mind — Think in systems. Build with clarity.",
    description:
      "Turn ideas into structured architectures, engineering blueprints, and implementation-ready context.",
    siteName: "Mind",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Mind — Think in systems. Build with clarity.",
    description:
      "Turn ideas into structured architectures, engineering blueprints, and implementation-ready context.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark",
  themeColor: "#080808",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${instrument.variable} ${geistMono.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{if(sessionStorage.getItem('mind.brand.preloader.v1')==='1'){document.documentElement.dataset.preloader='seen';}}catch(e){}})();",
          }}
        />
      </head>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
