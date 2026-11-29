'use client'

import React from 'react'
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CaretDown as ChevronDown,
  X,
  MagnifyingGlass,
  House,
  SidebarSimple,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import type { FiturAkses } from "@/lib/cache/fitur-akses";
import {
  getActiveMenu,
  getIcon,
  getMenuTitle,
  GROUP_ICON,
  GROUP_ORDER,
  ROLE_LABEL,
  sortFiturItems,
} from "@/lib/menu/config";
import type { SidebarGroupConfig } from "@/lib/menu/groups";
import { useBackToClose } from "@/components/shared/use-back-to-close";

type ThemeKey = 'light' | 'emerald' | 'blue' | 'purple' | 'rose' | 'slate';

/**
 * Sidebar palette. Semua tema gelap diturunkan dari satu bahasa warna:
 * latar pekat, teks putih berlapis (opacity), dan satu warna aksen terang
 * untuk penanda aktif. Tema terang memakai panel putih dengan aksen hijau.
 */
type ThemeColor = {
  dark: boolean;
  bg: string;
  accent: string; // hex: penanda aktif / ikon aktif
  swatch: string; // hex: bulatan pemilih tema
  text: string; // teks utama & item aktif
  muted: string; // teks item biasa
  faint: string; // label seksi, keterangan
  line: string; // garis pemisah
  hover: string;
  active: string; // latar item aktif
  tile: string; // latar tile ikon grup
  field: string; // latar kolom cari
  fieldFocus: string;
  toggleBtn: string;
};

const DARK_TONE = {
  dark: true,
  text: "text-white",
  muted: "text-white/70",
  faint: "text-white/45",
  line: "border-white/10",
  hover: "hover:bg-white/[0.06]",
  active: "bg-white/[0.11]",
  tile: "bg-white/[0.07]",
  field: "bg-white/[0.06] border border-white/10 placeholder:text-white/45",
  fieldFocus: "focus:bg-white/[0.09] focus:border-white/30 focus:ring-2 focus:ring-white/10",
  toggleBtn: "bg-white/10 border-white/15 text-white hover:bg-white/20",
};

const THEME_COLORS: Record<ThemeKey, ThemeColor> = {
  light: {
    dark: false,
    bg: "bg-white",
    accent: "#2f8a5f",
    swatch: "#ffffff",
    text: "text-[#0e2a20]",
    muted: "text-[#4d5a53]",
    faint: "text-[#8a948f]",
    line: "border-[#e8ece9]",
    hover: "hover:bg-[#f3f6f4]",
    active: "bg-[#e8f3ec]",
    tile: "bg-[#f3f6f4]",
    field: "bg-[#f5f7f6] border border-[#e3e7e5] placeholder:text-[#a3aca7]",
    fieldFocus: "focus:bg-white focus:border-[#0e2a20] focus:ring-4 focus:ring-[#0e2a20]/10",
    toggleBtn: "bg-white border-[#e3e7e5] text-[#0e2a20] hover:bg-[#f3f6f4]",
  },
  emerald: { ...DARK_TONE, bg: "bg-[#0e2a20]", accent: "#5fd0a0", swatch: "#0e2a20" },
  blue:    { ...DARK_TONE, bg: "bg-[#16304a]", accent: "#8cc4f0", swatch: "#16304a" },
  purple:  { ...DARK_TONE, bg: "bg-[#32264a]", accent: "#c4a6ee", swatch: "#32264a" },
  rose:    { ...DARK_TONE, bg: "bg-[#4a2833]", accent: "#f0a6b8", swatch: "#4a2833" },
  slate:   { ...DARK_TONE, bg: "bg-[#27323d]", accent: "#a9bfd2", swatch: "#27323d" },
};
const DEFAULT_THEME: ThemeKey = 'emerald';
const OPEN_GROUPS_KEY = 'eskahade_sidebar_open_groups';

function persistOpenFolders(folders: Record<string, boolean>) {
  try {
    const open = Object.keys(folders).filter(k => folders[k]);
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(open));
  } catch {}
}

interface SidebarProps {
  userRole?: string;
  userRoles?: string[];
  fiturAkses: FiturAkses[];
  sidebarGroups?: SidebarGroupConfig[];
  isCollapsed: boolean;
  toggleSidebar: () => void;
  isMobileOpen?: boolean;
  onMobileClose?: () => void;
  userName?: string;
  avatarUrl?: string | null;
}

export function Sidebar({ userRole = 'wali_kelas', userRoles, fiturAkses, sidebarGroups = [], isCollapsed, toggleSidebar, isMobileOpen = false, onMobileClose, userName = '', avatarUrl = null }: SidebarProps) {
  const pathname = usePathname();
  const [theme, setTheme] = useState<ThemeKey>(DEFAULT_THEME);

  const [mounted, setMounted] = useState(false);
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const initializedFoldersRef = useRef(false);

  // Build grouped menu dari fiturAkses
  const groupMap = new Map<string, FiturAkses[]>();
  for (const f of fiturAkses) {
    if (!groupMap.has(f.group_name)) groupMap.set(f.group_name, []);
    groupMap.get(f.group_name)!.push(f);
  }

  // Urutan & label grup dari tabel sidebar_groups (DB), dengan fallback ke
  // GROUP_ORDER legacy kalau tabel kosong/belum migrasi.
  const groupCfgMap = new Map<string, SidebarGroupConfig>();
  for (const g of sidebarGroups) groupCfgMap.set(g.group_name, g);

  const minUrutanOf = (group: string) => Math.min(...groupMap.get(group)!.map(i => i.urutan));

  // Semua grup terdaftar (termasuk yang disembunyikan) dianggap "terkonfigurasi"
  // supaya grup nonaktif TIDAK jatuh ke fallback GROUP_ORDER dan ikut tampil.
  const configuredSet = new Set(sidebarGroups.map(g => g.group_name));
  const cfgOrdered = [...sidebarGroups]
    .filter(g => g.is_active && groupMap.has(g.group_name))
    .sort((a, b) => (a.urutan - b.urutan) || a.group_name.localeCompare(b.group_name))
    .map(g => g.group_name);
  const fallbackOrder = GROUP_ORDER.filter(g => groupMap.has(g) && !configuredSet.has(g));
  const fallbackSet = new Set(fallbackOrder);
  const leftoverOrder = Array.from(groupMap.keys())
    .filter(g => !configuredSet.has(g) && !fallbackSet.has(g))
    .sort((a, b) => (minUrutanOf(a) - minUrutanOf(b)) || a.localeCompare(b));
  const orderedGroups = [...cfgOrdered, ...fallbackOrder, ...leftoverOrder];

  const groupLabel = (group: string) => groupCfgMap.get(group)?.label || group;

  const groupedMenu = orderedGroups
    .map(g => ({ group: g, label: groupLabel(g), items: sortFiturItems(groupMap.get(g)!) }))
    .map(g => {
      if (!searchQuery) return g;
      const lowerQuery = searchQuery.toLowerCase();
      const filteredItems = g.items.filter(i =>
        getMenuTitle(i.title).toLowerCase().includes(lowerQuery) ||
        (g.group !== '_standalone' && g.label.toLowerCase().includes(lowerQuery))
      );
      return { ...g, items: filteredItems };
    })
    .filter(g => g.items.length > 0);

  const activeHref = getActiveMenu(pathname, fiturAkses);

  // Mount: pulihkan grup sidebar yang terbuka
  useEffect(() => {
    setMounted(true);
    const savedTheme = localStorage.getItem('app-theme') as ThemeKey;
    if (savedTheme && THEME_COLORS[savedTheme]) {
      setTheme(savedTheme);
      document.documentElement.dataset.accent = savedTheme;
    }

    if (!initializedFoldersRef.current) {
      const savedRaw = localStorage.getItem(OPEN_GROUPS_KEY);
      if (savedRaw) {
        try {
          const parsed = JSON.parse(savedRaw);
          if (Array.isArray(parsed)) {
            const groupNames = new Set(groupedMenu.filter(g => g.group !== '_standalone').map(g => g.group));
            const valid = parsed.filter((g): g is string => typeof g === 'string' && groupNames.has(g));
            if (valid.length > 0) {
              const next: Record<string, boolean> = {};
              valid.forEach(g => { next[g] = true; });
              setOpenFolders(next);
            }
          }
        } catch {}
      }
      initializedFoldersRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-buka grup berisi halaman aktif (dan persist)
  useEffect(() => {
    if (!mounted) return;
    const activeGroup = groupedMenu.find(g =>
      g.group !== '_standalone' && g.items.some(i => i.href === activeHref)
    );
    if (activeGroup) {
      setOpenFolders(prev => {
        if (prev[activeGroup.group]) return prev;
        const next = { ...prev, [activeGroup.group]: true };
        persistOpenFolders(next);
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, pathname]);

  // Tutup drawer mobile saat pindah halaman
  useEffect(() => {
    if (isMobileOpen) onMobileClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Tombol Back HP / peramban menutup drawer, bukan pindah halaman.
  const beforeNavigate = useBackToClose(isMobileOpen, () => onMobileClose?.());
  const navigateFromDrawer = () => { beforeNavigate(); onMobileClose?.(); };

  const changeTheme = (newTheme: ThemeKey) => {
    setTheme(newTheme);
    localStorage.setItem('app-theme', newTheme);
    // Warna aksen ikut berubah di seluruh aplikasi (pintasan, menu, navigasi bawah).
    document.documentElement.dataset.accent = newTheme;
  };

  const toggleFolder = (group: string) => {
    if (isCollapsed) {
      toggleSidebar();
      const next = { [group]: true };
      setOpenFolders(next);
      persistOpenFolders(next);
    } else {
      setOpenFolders(prev => {
        const next = { ...prev, [group]: !prev[group] };
        persistOpenFolders(next);
        return next;
      });
    }
  };

  if (!mounted) return null;

  const c = THEME_COLORS[theme];
  const effectiveRoles = (userRoles && userRoles.length > 0) ? userRoles : [userRole];
  const roleLabels = effectiveRoles.filter(r => !r.includes(':')).map(r => ROLE_LABEL[r] ?? r.replace('_', ' '));

  // renderNavContent dipakai untuk desktop (mobile=false) DAN drawer mobile (mobile=true)
  const renderNavContent = (mobile = false) => {
    const collapsed = !mobile && isCollapsed;
    const searching = searchQuery.trim().length > 0;
    const accentStyle = { backgroundColor: c.accent } as React.CSSProperties;
    const initials = (userName || '?').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('');
    let sectionLabelShown = false;

    return (
      <div style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }} className={cn("flex flex-col h-full w-full relative transition-colors duration-500", c.text, c.bg)}>

        {/* ── HEADER: judul + Beranda + lipat (terlipat: hanya tombol perlebar) ── */}
        <div className={cn(
          "flex items-center shrink-0 relative w-full",
          collapsed ? "h-16 justify-center" : "h-16 justify-between pl-5 pr-3"
        )}>
          {!collapsed && <h2 className={cn("text-[20px] font-extrabold tracking-[-0.01em]", c.text)}>Layanan</h2>}
          <div className="flex items-center gap-0.5">
            {!collapsed && (
              <Link
                href="/dashboard"
                prefetch={true}
                onClick={mobile ? navigateFromDrawer : undefined}
                replace={mobile}
                title="Beranda"
                aria-label="Beranda"
                style={pathname === '/dashboard' ? { color: c.accent } : undefined}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full transition-colors",
                  pathname === '/dashboard' ? c.active : `${c.muted} ${c.hover}`
                )}
              >
                <House className="h-[18px] w-[18px]" />
              </Link>
            )}
            {!mobile && (
              <button
                onClick={toggleSidebar}
                title={collapsed ? "Perlebar sidebar" : "Lipat sidebar"}
                aria-label={collapsed ? "Perlebar sidebar" : "Lipat sidebar"}
                className={cn("flex h-9 w-9 items-center justify-center rounded-full transition-colors", c.muted, c.hover)}
              >
                <SidebarSimple className="h-[18px] w-[18px]" />
              </button>
            )}
            {mobile && (
              <>
                <button
                  onClick={onMobileClose}
                  className={cn("flex h-9 w-9 items-center justify-center rounded-full transition-colors", c.muted, c.hover)}
                  aria-label="Tutup menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* ── CARI MENU ── */}
        {!collapsed && (
          <div className="px-3 pb-3 shrink-0">
            <div className="relative">
              <MagnifyingGlass className={cn("absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4", c.faint)} />
              <input
                type="text"
                placeholder="Cari menu"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={cn(
                  "w-full h-10 pl-9 pr-8 text-[13px] rounded-xl outline-none transition-all duration-200",
                  c.text, c.field, c.fieldFocus
                )}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className={cn("absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5", c.muted, c.hover)}
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── NAV ── */}
        <nav className={cn(
          "flex-1 px-3 space-y-0.5 overflow-y-auto pb-6 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full transition-colors",
          collapsed ? "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "[&::-webkit-scrollbar]:w-1.5",
          c.dark ? "[&::-webkit-scrollbar-thumb]:bg-transparent hover:[&::-webkit-scrollbar-thumb]:bg-white/20" : "[&::-webkit-scrollbar-thumb]:bg-transparent hover:[&::-webkit-scrollbar-thumb]:bg-black/10"
        )}>
          {collapsed && (
            <Link
              href="/dashboard"
              prefetch={true}
              title="Beranda"
              aria-label="Beranda"
              className={cn("relative mb-1 flex h-11 w-full items-center justify-center rounded-xl transition-colors", c.hover)}
            >
              <span
                style={pathname === '/dashboard' ? { color: c.accent, backgroundColor: c.accent + '26' } : undefined}
                className={cn("flex h-8 w-8 items-center justify-center rounded-lg transition-colors", pathname !== '/dashboard' && `${c.tile} ${c.muted}`)}
              >
                <House className="h-[17px] w-[17px]" />
              </span>
            </Link>
          )}
          {groupedMenu.map(({ group, label, items }) => {

            // Item standalone (top-level, tanpa folder)
            if (group === '_standalone') {
              return items.filter(f => f.href !== '/dashboard').map((fitur) => {
                const Icon = getIcon(fitur.icon);
                const isActive = activeHref === fitur.href;
                return (
                  <div key={fitur.href} className="animate-in fade-in slide-in-from-left-2 duration-500">
                    <Link
                      href={fitur.href}
                      prefetch={true}
                      onClick={mobile ? navigateFromDrawer : undefined}
                      replace={mobile}
                      className={cn(
                        "w-full flex items-center transition-colors duration-200 group relative outline-none rounded-xl active:scale-[0.99] motion-reduce:transition-none",
                        collapsed ? "justify-center h-11 mb-1" : "gap-3 px-3 h-10",
                        isActive ? `${c.active} ${c.text} font-semibold` : `${c.muted} ${c.hover}`
                      )}
                    >
                      {isActive && !collapsed && (
                        <span aria-hidden style={accentStyle} className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full" />
                      )}
                      <Icon
                        style={isActive ? { color: c.accent } : undefined}
                        className="flex-shrink-0 w-[18px] h-[18px] transition-colors duration-200"
                      />
                      {!collapsed && <span className="text-[13px]">{getMenuTitle(fitur.title)}</span>}
                    </Link>
                  </div>
                );
              });
            }

            const GroupIcon = GROUP_ICON[group] ?? getIcon('Settings');
            const isOpen = searching || !!openFolders[group];
            const hasActiveChild = items.some(i => i.href === activeHref);
            const showSection = !collapsed && !sectionLabelShown;
            if (showSection) sectionLabelShown = true;

            return (
              <div key={group} className="animate-in fade-in slide-in-from-left-2 duration-500">
                {showSection && (
                  <p className={cn("px-3 pb-1.5 pt-4 text-[10.5px] font-bold uppercase tracking-[0.14em]", c.faint)}>Menu</p>
                )}
                <button
                  onClick={() => toggleFolder(group)}
                  aria-expanded={isOpen}
                  className={cn(
                    "w-full flex items-center transition-colors duration-200 group relative outline-none rounded-xl active:scale-[0.99] motion-reduce:transition-none",
                    collapsed ? "justify-center h-11 mb-1" : "justify-between gap-2.5 pl-1.5 pr-3 h-11",
                    c.hover,
                    hasActiveChild || isOpen ? c.text : c.muted
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      style={hasActiveChild ? { color: c.accent, backgroundColor: c.accent + '26' } : undefined}
                      className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-200", !hasActiveChild && c.tile)}
                    >
                      <GroupIcon className="h-[17px] w-[17px]" />
                    </span>
                    {!collapsed && <span className="truncate text-[13px] font-semibold">{label}</span>}
                  </span>
                  {!collapsed && (
                    <ChevronDown
                      size={13}
                      className={cn("shrink-0 transition-transform duration-300", c.faint, isOpen ? "rotate-0" : "-rotate-90")}
                    />
                  )}
                </button>

                {!collapsed && (
                  <div className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-300 ease-in-out",
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  )}>
                    <div className="min-w-0 overflow-hidden">
                      <div className={cn("ml-[21px] mt-0.5 mb-1.5 space-y-px border-l pl-3", c.line)}>
                        {items.map((fitur) => {
                          const isActive = activeHref === fitur.href;
                          const ItemIcon = getIcon(fitur.icon);
                          return (
                            <Link
                              key={fitur.href}
                              href={fitur.href}
                              prefetch={true}
                              onClick={mobile ? navigateFromDrawer : undefined}
                              replace={mobile}
                              className={cn(
                                "relative flex h-9 items-center rounded-lg px-2.5 text-[13px] transition-colors duration-200 active:scale-[0.99] motion-reduce:transition-none",
                                isActive ? `${c.active} ${c.text} font-semibold` : `${c.muted} ${c.hover} font-medium`
                              )}
                            >
                              {isActive && (
                                <span aria-hidden style={accentStyle} className="absolute -left-[13px] top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full" />
                              )}
                              <ItemIcon
                                style={isActive ? { color: c.accent } : undefined}
                                className={cn("mr-2.5 h-4 w-4 shrink-0 transition-colors duration-200", !isActive && "opacity-70")}
                              />
                              <span className="truncate">{getMenuTitle(fitur.title)}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {groupedMenu.length === 0 && (
            <p className={cn("px-3 py-6 text-center text-[12.5px]", c.faint)}>Menu tidak ditemukan</p>
          )}
        </nav>

        {/* ── FOOTER: akun + warna tema ── */}
        <div className={cn("shrink-0 border-t", c.line, collapsed ? "flex justify-center py-3" : "px-3 pb-3 pt-3")}>
          {collapsed ? (
            <span
              title={userName ? `${userName} · ${roleLabels.join(', ')}` : roleLabels.join(', ')}
              className={cn("flex h-9 w-9 items-center justify-center overflow-hidden rounded-full text-[12px] font-bold", c.tile, c.text)}
            >
              {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
            </span>
          ) : (
            <>
              <div className="flex items-center gap-2.5 px-1">
                <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-[12px] font-bold", c.tile, c.text)}>
                  {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
                </span>
                <div className="min-w-0">
                  <p className={cn("truncate text-[13px] font-semibold leading-tight", c.text)} title={userName}>{userName || 'Pengguna'}</p>
                  <p className={cn("mt-0.5 truncate text-[11.5px] leading-tight", c.faint)} title={roleLabels.join(', ')}>
                    {roleLabels.slice(0, 2).join(', ')}{roleLabels.length > 2 ? ` +${roleLabels.length - 2}` : ''}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between px-1" role="group" aria-label="Warna tema">
                <span className={cn("text-[11.5px] font-medium", c.faint)}>Warna</span>
                <div className="flex items-center gap-2">
                  {(Object.keys(THEME_COLORS) as ThemeKey[]).map(t => (
                    <button
                      key={t}
                      onClick={() => changeTheme(t)}
                      title={t.charAt(0).toUpperCase() + t.slice(1)}
                      aria-label={'Tema ' + t}
                      aria-pressed={theme === t}
                      style={{ backgroundColor: THEME_COLORS[t].swatch, outlineColor: c.accent }}
                      className={cn(
                        "h-[18px] w-[18px] rounded-full border transition-transform duration-200 active:scale-95 motion-reduce:transition-none",
                        c.dark ? "border-white/25" : "border-[#d5dbd8]",
                        theme === t ? "outline outline-2 outline-offset-2" : "hover:scale-110"
                      )}
                    />
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Overlay mobile */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-sm z-40 md:hidden animate-in fade-in"
          onClick={onMobileClose}
        />
      )}

      {/* Desktop sidebar */}
      <div className={cn(
        "no-print hidden md:flex flex-col fixed inset-y-0 z-50 transition-all duration-300 ease-in-out",
        isCollapsed ? "w-16" : "w-60"
      )}>
        {renderNavContent()}
      </div>

      {/* Drawer mobile */}
      <div className={cn(
        "no-print fixed inset-y-0 left-0 z-50 w-[280px] overflow-hidden pb-[var(--sab)] pt-[var(--sat)] shadow-2xl transform transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] md:hidden", c.bg,
        isMobileOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        {renderNavContent(true)}
      </div>
    </>
  );
}
