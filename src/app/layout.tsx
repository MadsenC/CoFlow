import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CoFlow",
  description: "Live run-of-show for event and broadcast crews",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-white text-neutral-900">{children}</body>
    </html>
  );
}
