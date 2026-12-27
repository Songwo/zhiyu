import type { ReactNode } from "react";
import "@/styles.css";

export const dynamic = "force-dynamic";

// Next.js reads this server-only export alongside the root layout.
export const metadata = {
  title: "知屿 Zhiyu",
  icons: { icon: "/favicon.svg" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" className="antialiased" data-zhiyu-web="1" suppressHydrationWarning>
      <head>
        <link rel="preload" as="fetch" href="/api/web/store" crossOrigin="anonymous" />
      </head>
      <body>
        <div id="root">{children}</div>
      </body>
    </html>
  );
}
