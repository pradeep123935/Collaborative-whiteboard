import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Paperroom · Shared whiteboard", description: "Draw and diagram together in a shared room." };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
