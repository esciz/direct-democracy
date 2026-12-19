import type { Metadata, Viewport } from "next";
import { PropsWithChildren, Suspense } from "react";

import "./globals.css";
import { paths } from "@/lib/ai/site";
import { AdminPreviewBanner } from "@/components/ui/admin-preview-banner";
import { MobileBottomNav } from "@/components/ui/nav-links";
import { MainNav } from "@/components/ui/main-nav";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.directyourdemocracy.com"),
  title: "Direct Democracy",
  description: "Find local government meetings, understand the agenda, and learn how to take part. Follow decisions and vote on the issues that matter to your community.",
  applicationName: "Direct Democracy",
  manifest: "/manifest.webmanifest",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Direct Democracy",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f7fa",
};

export default function RootLayout({ children }: PropsWithChildren) {
  return (
    <html lang="en" data-scroll-behavior="smooth" data-theme="civic-light" suppressHydrationWarning>
      <head>
        <link rel="ai-catalog" href={paths.catalog} />
        <link rel="ard" href={paths.ard} />
        <link rel="describedby" type="text/plain" href={paths.overview} />
        <link rel="service-desc" type="application/vnd.oai.openapi+json" href={paths.schema} />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var theme=localStorage.getItem('dd-theme');if(theme==='dark'){document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark';document.querySelector('meta[name=theme-color]')?.setAttribute('content','#091729')}}catch(e){}",
          }}
        />
      </head>
      <body className="antialiased">
        <MainNav />
        <div className="app-shell mx-auto flex min-h-screen w-full max-w-7xl flex-col px-3 sm:px-5 lg:px-8">
          <AdminPreviewBanner />
          <main className="flex-1">{children}</main>
          <Suspense><MobileBottomNav /></Suspense>
        </div>
      </body>
    </html>
  );
}
