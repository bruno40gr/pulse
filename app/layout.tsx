import type { Metadata, Viewport } from "next";
import { interactionVariables } from '@/lib/interaction-theme'
import localFont from "next/font/local";
import "./globals.css";

const archivo = localFont({
  src: "./fonts/archivo-wght.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  display: "swap",
});

const asap = localFont({
  src: "./fonts/asap-wght.woff2",
  variable: "--font-asap",
  weight: "100 900",
  display: "swap",
});

const dmSans = localFont({
  src: "./fonts/dm-sans-wght.woff2",
  variable: "--font-dm-sans",
  weight: "400 700",
  display: "swap",
});

const baloo2 = localFont({
  src: "./fonts/Baloo2-variable.ttf",
  variable: "--font-baloo-2",
  weight: "600 700",
  display: "swap",
});

const pridi = localFont({
  src: [
    { path: "./fonts/pridi-400.woff2", weight: "400" },
    { path: "./fonts/pridi-500.woff2", weight: "500" },
    { path: "./fonts/pridi-600.woff2", weight: "600" },
    { path: "./fonts/pridi-700.woff2", weight: "700" },
  ],
  variable: "--font-pridi",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hey, Cohen",
  description: "Smart SMS for small businesses",
  icons: {
    icon: "https://res.cloudinary.com/diy08lj9x/image/upload/v1790707365/favicon_system_wdq6oi.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      style={interactionVariables}
      className={`${dmSans.variable} ${baloo2.variable} ${pridi.variable} ${archivo.variable} ${asap.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
      </body>
    </html>
  );
}