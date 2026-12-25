import type { Metadata } from "next";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:3000"),
  title: "NutriTrack AI Nutrition and Calorie Tracker",
  description: "AI powered, local nutrition tracking for calories and macros with Gemini Vision.",
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/logo.jpg" },
    ],
    apple: "/logo.jpg",
  },
  openGraph: {
    title: "NutriTrack AI Nutrition and Calorie Tracker",
    description: "AI powered, local nutrition tracking for calories and macros with Gemini Vision.",
    images: [{ url: "/logo.jpg", width: 1024, height: 1024 }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body
        className="min-h-full flex flex-col bg-bg text-text-primary"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
