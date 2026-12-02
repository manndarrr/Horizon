import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Horizon | Personal banking",
  description: "A modern personal banking dashboard.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en"><body>{children}</body></html>
  );
}
