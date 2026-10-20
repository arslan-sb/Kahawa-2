import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { FeedbackProvider } from "@/components/feedback";
import "./globals.css";

// Fonts come from the local `geist` package (no Google Fonts download), so the app works offline.
export const metadata: Metadata = {
  title: "Kahawa",
  description: "Offline Luganda and English voice reports on coffee pests and diseases, with a human extension officer in the loop.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full`}>
      <body className="min-h-full font-sans antialiased">
        <FeedbackProvider>{children}</FeedbackProvider>
      </body>
    </html>
  );
}
