'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  X,
  Lightning,
  BellRinging,
  CornersOut,
  Export as ShareIcon,
  PlusSquare,
  DotsThreeVertical,
} from '@phosphor-icons/react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const SNOOZE_DAYS = 3;
const SNOOZE_MS = SNOOZE_DAYS * 24 * 60 * 60 * 1000;
const DISMISSED_KEY = 'pwa_install_dismissed_at';
const INSTALLED_KEY = 'pwa_installed';
const FONT = { fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' };

const BENEFITS = [
  { icon: Lightning, title: 'Buka sekali ketuk', desc: 'Langsung dari layar utama, tanpa mengetik alamat.' },
  { icon: CornersOut, title: 'Layar penuh', desc: 'Tampil seperti aplikasi, tanpa bilah alamat peramban.' },
  { icon: BellRinging, title: 'Notifikasi lebih andal', desc: 'Pemberitahuan pesantren sampai ke HP Anda.' },
];

function AppIcon({ size }: { size: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <span className={`flex shrink-0 items-center justify-center bg-white shadow-sm ring-1 ring-black/5 ${lg ? 'h-20 w-20 rounded-[22px]' : 'h-11 w-11 rounded-xl'}`}>
      <Image src="/logo.png" alt="" width={lg ? 56 : 30} height={lg ? 56 : 30} className={lg ? 'h-14 w-14 object-contain' : 'h-[30px] w-[30px] object-contain'} />
    </span>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0e2a20] text-[12px] font-bold text-white">{n}</span>
      <span className="pt-0.5 text-[13.5px] leading-relaxed text-[#33413a]">{children}</span>
    </li>
  );
}

export function PwaInstallPrompt() {
  const pathname = usePathname();
  const [isMounted, setIsMounted] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isSnoozed, setIsSnoozed] = useState(true);
  const [isInstalled, setIsInstalled] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [closing, setClosing] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    setIsMounted(true);

    // 1. Cek apakah sudah dalam mode Standalone (PWA terinstall)
    const checkStandalone = () => {
      const isStandaloneMode =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
        document.referrer.includes('android-app://') ||
        // Di dalam APK Android (Capacitor) aplikasi sudah terpasang.
        /ESKAHADE_APP_NATIVE/i.test(window.navigator.userAgent);

      setIsStandalone(isStandaloneMode);
      return isStandaloneMode;
    };

    if (checkStandalone()) {
      return;
    }

    // 2. Cek status install & snooze dari localStorage
    const installed = localStorage.getItem(INSTALLED_KEY) === 'true';
    if (installed) {
      setIsInstalled(true);
      return;
    }

    const dismissedAt = localStorage.getItem(DISMISSED_KEY);
    if (dismissedAt) {
      const timePassed = Date.now() - parseInt(dismissedAt, 10);
      setIsSnoozed(timePassed < SNOOZE_MS);
    } else {
      setIsSnoozed(false);
    }

    // 3. Cek apakah perangkat iOS
    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    // 4. Tangkap event beforeinstallprompt
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, 'true');
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const closeModal = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShowModal(false); return; }
    setClosing(true);
    window.setTimeout(() => { setShowModal(false); setClosing(false); }, 220);
  };

  const handleDismiss = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    localStorage.setItem(DISMISSED_KEY, Date.now().toString());
    setIsSnoozed(true);
    setShowModal(false);
  };

  /** Native prompt when the browser offers one; otherwise show manual steps. */
  const handleInstallClick = async () => {
    if (!isIos && deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          localStorage.setItem(INSTALLED_KEY, 'true');
          setIsInstalled(true);
        } else {
          handleDismiss();
        }
        setDeferredPrompt(null);
        setShowModal(false);
        return;
      } catch (err) {
        console.error('PWA install error:', err);
      }
    }
    setShowModal(true);
  };

  // Jangan render di server atau jika sudah standalone / installed / snoozed
  if (!isMounted || isStandalone || isInstalled || isSnoozed) {
    return null;
  }

  // Di dashboard (HP) ada navigasi bawah 60px: banner diletakkan di atasnya.
  const aboveBottomNav = pathname?.startsWith('/dashboard');
  const canPromptNatively = !isIos && !!deferredPrompt;

  return (
    <>
      {/* ── Banner ringkas ── */}
      {!showModal && (
        <div
          style={FONT}
          className={`fixed inset-x-3 z-50 animate-in fade-in slide-in-from-bottom-4 duration-300 md:inset-x-auto md:right-5 md:w-[380px] ${
            aboveBottomNav ? 'bottom-[calc(60px+0.75rem+var(--sab))] md:bottom-5' : 'bottom-[max(0.75rem,var(--sab))] md:bottom-5'
          }`}
        >
          <div className="flex items-center gap-3 rounded-2xl bg-white p-2.5 pr-2 shadow-[0_10px_30px_-6px_rgba(14,42,32,0.25)] ring-1 ring-black/5">
            <button type="button" onClick={() => setShowModal(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Lihat cara memasang ESKAHADE">
              <AppIcon size="sm" />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-bold text-[#0e2a20]">Pasang ESKAHADE</span>
                <span className="block truncate text-[12px] text-[#6b7670]">Buka lebih cepat dari layar utama</span>
              </span>
            </button>
            <button
              type="button"
              onClick={handleInstallClick}
              className="h-9 shrink-0 rounded-full bg-[#0e2a20] px-4 text-[13px] font-bold text-white transition hover:bg-[#143a2c] active:scale-95"
            >
              Pasang
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Tutup, tampilkan lagi 3 hari lagi"
              title="Tutup (muncul lagi 3 hari kemudian)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8a948f] transition hover:bg-[#f3f6f4] hover:text-[#0e2a20]"
            >
              <X className="h-4 w-4" weight="bold" />
            </button>
          </div>
        </div>
      )}

      {/* ── Lembar penjelasan & cara memasang ── */}
      {showModal && (
        <div style={FONT} className="fixed inset-0 z-[100] text-[#14211b] md:flex md:items-center md:justify-center md:p-6">
          <div aria-hidden="true" onClick={closeModal} className={`absolute inset-0 bg-black/45 backdrop-blur-[2px] ${closing ? 'notif-fade-out' : 'notif-fade-in'}`} />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-title"
            className={`absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-[28px] bg-white pb-[var(--sab)] shadow-[0_-12px_40px_rgba(14,42,32,0.18)] md:relative md:inset-auto md:w-[420px] md:rounded-3xl md:pb-0 md:shadow-2xl ${closing ? 'notif-sheet-out' : 'notif-sheet-in'}`}
          >
            <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-[#d5dbd8] md:hidden" aria-hidden="true" />
            <button
              type="button"
              onClick={closeModal}
              aria-label="Tutup"
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f6f4] text-[#0e2a20] transition hover:bg-[#e8eeea]"
            >
              <X className="h-4 w-4" weight="bold" />
            </button>

            <div className="flex flex-col items-center px-6 pb-2 pt-6 text-center">
              <AppIcon size="lg" />
              <h2 id="pwa-install-title" className="mt-4 text-[22px] font-extrabold tracking-[-0.02em] text-[#0e2a20]">Pasang ESKAHADE</h2>
              <p className="mt-1 max-w-[300px] text-[14px] leading-relaxed text-[#6b7670]">
                Akses sistem pesantren langsung dari layar utama HP Anda.
              </p>
            </div>

            <ul className="space-y-4 px-6 py-5">
              {BENEFITS.map(({ icon: Icon, title, desc }) => (
                <li key={title} className="flex items-start gap-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                    <Icon className="h-5 w-5" weight="duotone" />
                  </span>
                  <span>
                    <span className="block text-[14px] font-bold text-[#0e2a20]">{title}</span>
                    <span className="block text-[13px] leading-snug text-[#6b7670]">{desc}</span>
                  </span>
                </li>
              ))}
            </ul>

            {!canPromptNatively && (
              <div className="mx-6 mb-2 rounded-2xl bg-[#f5f7f6] p-4">
                <p className="mb-3 text-[13px] font-bold text-[#0e2a20]">
                  {isIos ? 'Cara memasang di iPhone / iPad' : 'Cara memasang'}
                </p>
                <ol className="space-y-2.5">
                  {isIos ? (
                    <>
                      <Step n={1}>Buka halaman ini di <b>Safari</b>, lalu ketuk <b>Bagikan</b> <ShareIcon className="mb-0.5 inline h-4 w-4" weight="bold" />.</Step>
                      <Step n={2}>Pilih <b>Tambahkan ke Layar Utama</b> <PlusSquare className="mb-0.5 inline h-4 w-4" weight="bold" />.</Step>
                      <Step n={3}>Ketuk <b>Tambah</b> di pojok kanan atas.</Step>
                    </>
                  ) : (
                    <>
                      <Step n={1}>Ketuk menu peramban <DotsThreeVertical className="mb-0.5 inline h-4 w-4" weight="bold" /> di pojok kanan atas.</Step>
                      <Step n={2}>Pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.</Step>
                      <Step n={3}>Ketuk <b>Instal</b> untuk konfirmasi.</Step>
                    </>
                  )}
                </ol>
              </div>
            )}

            <div className="space-y-1 px-6 pb-6 pt-3">
              {canPromptNatively && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="flex h-12 w-full items-center justify-center rounded-full bg-[#0e2a20] text-[15px] font-bold text-white transition hover:bg-[#143a2c] active:scale-[0.99]"
                >
                  Pasang sekarang
                </button>
              )}
              <button
                type="button"
                onClick={handleDismiss}
                className="flex h-11 w-full items-center justify-center rounded-full text-[14px] font-semibold text-[#6b7670] transition hover:bg-[#f3f6f4] hover:text-[#0e2a20]"
              >
                Nanti saja
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
