import React from 'react'
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "sonner";
import { VersionWatcher } from '@/components/version-watcher'
import { PageTransitionReady } from '@/components/shared/page-transition'
import { SystemBarsSync } from '@/components/native/system-bars-sync'
import { PwaInstallPrompt } from '@/components/pwa-install-prompt'
import { NativePushRuntime } from '@/components/native/native-push-runtime'

export const metadata: Metadata = {
  title: "ESKAHADE",
  description: "Sistem Informasi Manajemen Terpadu Pondok Pesantren Sukahideng",
  applicationName: "ESKAHADE",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "ESKAHADE",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192x192.png",  sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png",  sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)",  color: "#020617" },
  ],
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        {/* Warna aksen pilihan pengguna (tema sidebar) dipasang sebelum render pertama agar tidak berkedip. */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('app-theme');if(t)document.documentElement.dataset.accent=t}catch(e){}" }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
        <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Outfit:wght@500;700&display=swap" rel="stylesheet" />
        {/* Font Arab gaya mushaf (naskh) untuk teks hafalan */}
        <link href="https://fonts.googleapis.com/css2?family=Scheherazade+New:wght@400;700&family=Amiri+Quran&display=swap" rel="stylesheet" />
        {/* PWA meta tags tambahan untuk iOS Safari */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="ESKAHADE" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="apple-touch-icon" sizes="152x152" href="/icon-152x152.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="mask-icon" href="/logo.png" color="#15803d" />
        <link rel="shortcut icon" href="/favicon.ico" />
        {/* Unregister legacy service worker to prevent stale Server Action bundles */}
        <script dangerouslySetInnerHTML={{
          __html: `
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', async function() {
                try {
                  const regs = await navigator.serviceWorker.getRegistrations();
                  await Promise.all(
                    regs
                      .filter(function(reg) { return reg.active?.scriptURL?.includes('/sw.js') || reg.waiting?.scriptURL?.includes('/sw.js') || reg.installing?.scriptURL?.includes('/sw.js'); })
                      .map(function(reg) { return reg.unregister(); })
                  );
                  if ('caches' in window) {
                    const keys = await caches.keys();
                    await Promise.all(
                      keys
                        .filter(function(key) { return key.indexOf('sukahideng-') === 0; })
                        .map(function(key) { return caches.delete(key); })
                    );
                  }
                  console.log('Legacy SW cache cleared');
                } catch (err) {
                  console.log('SW cleanup failed:', err);
                }
              });
            }
          `
        }} />
      </head>
      <body style={{ fontFamily: "'Inter', sans-serif" }}>
        {children}
        <Toaster position="top-center" richColors />
        <VersionWatcher />
        <PageTransitionReady />
        <SystemBarsSync />
        <PwaInstallPrompt />
        <NativePushRuntime />
      </body>
    </html>
  );
}
