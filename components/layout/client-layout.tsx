'use client'

import React from 'react'

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MobileMenuSheet } from "@/components/layout/mobile-menu-sheet";
import { DashboardMenuContext, DashboardSidebarContext } from "@/components/layout/menu-context";
import { cn } from "@/lib/utils";
import { getActiveMenu, getMenuTitle } from "@/lib/menu/config";
import type { FiturAkses } from "@/lib/cache/fitur-akses";
import type { SidebarGroupConfig } from "@/lib/menu/groups";
import { IconContext, List as MenuIcon } from "@phosphor-icons/react";

interface ClientLayoutProps {
  children: React.ReactNode;
  userRole: string;
  userRoles?: string[];
  userEmail: string;
  userName: string;
  avatarUrl?: string | null;
  fiturAkses: FiturAkses[];
  sidebarGroups?: SidebarGroupConfig[];
  globalBottomNavEnabled: boolean;
  userShowBottomNav: boolean;
}

export function ClientLayout({ children, userRole, userRoles, userName, avatarUrl, fiturAkses, sidebarGroups = [], globalBottomNavEnabled, userShowBottomNav }: ClientLayoutProps) {
  // State collapse dipersist ke localStorage agar pilihan user bertahan antar sesi
  const [isCollapsed, setIsCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('eskahade_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  // Header shows the module title only once the page's own <h1> has scrolled
  // out of view (iOS large-title pattern), so the name never appears twice.
  const mainRef = useRef<HTMLElement>(null);
  const [pageTitleVisible, setPageTitleVisible] = useState(true);
  const [hasPageTitle, setHasPageTitle] = useState(true);
  // Whole header slides away while scrolling down and returns on scroll up.
  const [headerHidden, setHeaderHidden] = useState(false);
  const openMenu = () => { setIsMobileSidebarOpen(false); setIsMobileOpen(true); };
  const openSidebar = () => { setIsMobileOpen(false); setIsMobileSidebarOpen(true); };
  const pathname = usePathname();
  const isDashboardHome = pathname === '/dashboard';
  const searchParams = useSearchParams();
  const returnTo = searchParams.get('returnTo');
  const showSetupReturn = returnTo === '/dashboard/setup-tahun-ajaran' && pathname !== '/dashboard/setup-tahun-ajaran';

  // Current module for the header: menu title + its sidebar group as context.
  const activeHref = getActiveMenu(pathname ?? '', fiturAkses);
  const activeItem = activeHref ? fiturAkses.find(f => f.href === activeHref) : undefined;
  const STATIC_TITLES: Record<string, string> = { '/dashboard/profil': 'Profil Saya', '/dashboard/notifikasi': 'Notifikasi' };
  const staticTitle = Object.entries(STATIC_TITLES).find(([href]) => pathname === href || pathname?.startsWith(href + '/'))?.[1];
  const moduleTitle = activeItem ? getMenuTitle(activeItem.title) : staticTitle ?? null;
  const moduleGroup = activeItem && activeItem.group_name !== '_standalone'
    ? (sidebarGroups.find(g => g.group_name === activeItem.group_name)?.label || activeItem.group_name)
    : null;

  useEffect(() => {
    const main = mainRef.current;
    if (!main || isDashboardHome) return;
    let io: IntersectionObserver | null = null;
    let observed: Element | null = null;
    let frame = 0;
    // Pages render their title late (loading states), so re-check on DOM changes.
    const attach = () => {
      frame = 0;
      const h1 = main.querySelector('h1');
      if (h1 === observed) return;
      io?.disconnect();
      observed = h1;
      setHasPageTitle(!!h1);
      if (!h1) { setPageTitleVisible(false); return; }
      io = new IntersectionObserver(([entry]) => setPageTitleVisible(entry.isIntersecting), { root: main });
      io.observe(h1);
    };
    attach();
    const mo = new MutationObserver(() => { if (!frame) frame = window.requestAnimationFrame(attach); });
    mo.observe(main, { childList: true, subtree: true });
    return () => {
      io?.disconnect();
      mo.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname, isDashboardHome]);

  useEffect(() => {
    const main = mainRef.current;
    setHeaderHidden(false);
    if (!main || isDashboardHome) return;
    let last = main.scrollTop;
    const HEADER = 56;   // header height (h-14)
    const DELTA = 6;     // ignore tiny jitters
    let hidden = false;
    let lockUntil = 0;   // the content area resizes while the header animates; ignore that
    const set = (next: boolean) => {
      if (next === hidden) return;
      hidden = next;
      lockUntil = performance.now() + 350;
      setHeaderHidden(next);
    };
    const onScroll = () => {
      const y = main.scrollTop;
      if (performance.now() < lockUntil) { last = y; return; }
      const diff = y - last;
      if (y <= HEADER) set(false);
      else if (diff > DELTA) set(true);
      else if (diff < -DELTA) set(false);
      if (Math.abs(diff) > DELTA || y <= HEADER) last = y;
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => main.removeEventListener('scroll', onScroll);
  }, [pathname, isDashboardHome]);

  const bottomNavShown = globalBottomNavEnabled && userShowBottomNav;
  const collapseHeader = pageTitleVisible || headerHidden;

  // Halaman kuitansi dirender tanpa chrome (sidebar/header/padding) agar hasil
  // cetak & tampilan hanya berisi dokumen kuitansi, konsisten di semua device.
  if (pathname?.includes('/kuitansi/')) {
    return <IconContext.Provider value={{ weight: "duotone" }}>{children}</IconContext.Provider>;
  }

  return (
    <IconContext.Provider value={{ weight: "duotone" }}>
      <DashboardMenuContext.Provider value={openMenu}>
      <DashboardSidebarContext.Provider value={openSidebar}>
      <div className="staff-app relative flex h-[100dvh] w-full overflow-hidden bg-slate-50 font-sans text-slate-900 antialiased selection:bg-green-100 selection:text-green-900">

      {/* Sidebar desktop */}
      <Sidebar
        userName={userName}
        avatarUrl={avatarUrl}
        userRole={userRole}
        userRoles={userRoles}
        fiturAkses={fiturAkses}
        sidebarGroups={sidebarGroups}
        isCollapsed={isCollapsed}
        isMobileOpen={isMobileSidebarOpen}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
        toggleSidebar={() => {
          setIsCollapsed(prev => {
            const next = !prev;
            try {
              localStorage.setItem('eskahade_sidebar_collapsed', String(next));
            } catch {}
            return next;
          });
        }}
      />

      {/* 2. AREA KONTEN (DYNAMIC PADDING) */}
      <div
        className={cn(
          "relative flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out h-full [--dashboard-sidebar-offset:0px]",
          bottomNavShown ? "[--bn:calc(60px+var(--sab))] md:[--bn:0px]" : "[--bn:0px]",
          isCollapsed ? "md:pl-16 md:[--dashboard-sidebar-offset:4rem]" : "md:pl-60 md:[--dashboard-sidebar-offset:15rem]"
        )}
      >
        {/* Status bar strip (module pages): content scrolls under the phone's
            status bar without colliding with its icons. Zero height on desktop
            and in plain browsers. The home hero instead extends under it. */}
        {!isDashboardHome && (
          <div aria-hidden className="no-print pointer-events-none fixed inset-x-0 top-0 z-[45] h-[var(--sat)] bg-white/85 backdrop-blur-xl" />
        )}

        {/* HEADER */}
        {!isDashboardHome && <div style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }} className={cn(
          "no-print z-40 w-full h-14 shrink-0 bg-white/85 backdrop-blur-xl border-b border-[#eef0ee] flex items-center px-4 md:px-8",
          // Pages with their own title: the header floats over the content and only
          // shows once that title is gone and the user scrolls up. Otherwise it stays put.
          hasPageTitle
            ? cn("absolute inset-x-0 top-[var(--sat)] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
                collapseHeader ? "translate-y-[calc(-100%-var(--sat))] opacity-0 pointer-events-none" : "translate-y-0 opacity-100 shadow-[0_1px_12px_rgba(14,42,32,0.06)]")
            : "sticky top-0 mt-[var(--sat)]"
        )} aria-hidden={(hasPageTitle && collapseHeader) || undefined}>
          <div className="w-full">
            <Header
                userName={userName}
                userRole={userRole}
                userRoles={userRoles}
                avatarUrl={avatarUrl}
                moduleTitle={moduleTitle}
                moduleGroup={moduleGroup}
                showModuleTitle={!pageTitleVisible}
                showMenuButton={!bottomNavShown}
                onMenuClick={openMenu} onSidebarClick={openSidebar}
            />
          </div>
        </div>}

        {/* MAIN CONTENT */}
        <main ref={mainRef} className={cn("relative flex-1 overflow-y-auto scroll-smooth scrollbar-thin scrollbar-thumb-slate-300 scrollbar-track-transparent", isDashboardHome ? "bg-white" : cn("bg-slate-50/50 px-4 pb-4 md:px-8 md:pb-8",
          // Floating header (page has its own title): content sits under the status bar,
          // so it needs the safe-area inset. In-flow header already reserves it via mt-[--sat];
          // adding it again pushes sticky sub-headers (sticky -top-4/-top-8) down by a status bar.
          hasPageTitle ? "pt-[calc(1rem+var(--sat))] md:pt-[calc(2rem+var(--sat))]" : "pt-4 md:pt-8"))}>
          <div className={cn("w-full", isDashboardHome ? "min-h-full pb-[calc(60px+var(--sab))] md:pb-0" : "max-w-7xl mx-auto space-y-6 pb-[calc(60px+1rem+var(--sab))] md:pb-4 animate-in fade-in slide-in-from-bottom-4 duration-700 ease-out")}>
            {showSetupReturn ? (
              <div className="no-print sticky top-0 z-30 flex justify-end">
                <Link
                  href="/dashboard/setup-tahun-ajaran"
                  className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white/95 px-4 py-2 text-sm font-bold text-emerald-700 shadow-sm backdrop-blur transition hover:bg-emerald-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Kembali ke Setup
                </Link>
              </div>
            ) : null}
            {children}
          </div>
        </main>

        {/* BOTTOM NAV — mobile only, di dalam flex column jadi tidak nutup konten */}
        <BottomNav
          fiturAkses={fiturAkses}
          globalEnabled={globalBottomNavEnabled}
          userShowBottomNav={userShowBottomNav}
          onOpenMenu={openMenu}
          menuOpen={isMobileOpen}
        />
        {/* Bottom nav dimatikan: tombol Menu melayang agar semua modul tetap terjangkau di HP. */}
        {!bottomNavShown && (
          <button
            type="button"
            onClick={openMenu}
            aria-label="Buka menu"
            aria-haspopup="dialog"
            aria-expanded={isMobileOpen}
            className="no-print fixed bottom-[calc(1rem+var(--sab))] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-solid)] text-white shadow-[0_10px_24px_-6px_rgba(7,22,15,0.45)] transition active:scale-90 md:hidden"
          >
            <MenuIcon className="h-6 w-6" weight="bold" aria-hidden="true" />
          </button>
        )}
        <MobileMenuSheet
          open={isMobileOpen}
          items={fiturAkses}
          groups={sidebarGroups}
          onClose={() => setIsMobileOpen(false)}
        />
      </div>
    </div>
        </DashboardSidebarContext.Provider>
    </DashboardMenuContext.Provider>
    </IconContext.Provider>
  );
}
