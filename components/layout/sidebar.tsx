'use client'

import React from 'react'
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CaretLeft as ChevronLeft,
  CaretRight as ChevronRight,
  CaretDown as ChevronDown,
  X,
  MagnifyingGlass,
  SquaresFour,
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

type ThemeColor = {
  bg: string;
  baseText: string;
  borderBase: string;
  logoText: string;
  toggleBtn: string;
  glowText: string;
  activeText: string;
  activeBg: string;
  activeBorder: string;
  hoverBg: string;
  hoverText: string;
  mutedText: string;
  folderActiveBg: string;
  folderOpenBg: string;
  indicator: string;
  glowBg: string;
  footerBg: string;
  footerGlow: string;
  themeIcon: string;
  themeActiveBorder: string;
  roleBadge: string;
  roleLabel: string;
  searchBg: string;
  searchBorder: string;
  searchFocus: string;
  searchPlaceholder: string;
};

const PASTEL_LIGHT: ThemeColor = {
  bg: "bg-white",
  baseText: "text-[#14211b]",
  borderBase: "border-[#eef0ee]",
  logoText: "text-[#0e2a20]",
  toggleBtn: "bg-white border-[#e3e7e5] text-[#0e2a20] hover:bg-[#f3f6f4]",
  glowText: "text-[#2f8a5f]",
  activeText: "text-[#0e2a20]",
  activeBg: "bg-[#e8f3ec]",
  activeBorder: "border-transparent",
  hoverBg: "hover:bg-[#f3f6f4]",
  hoverText: "group-hover:text-[#0e2a20]",
  mutedText: "text-[#4d5a53]",
  folderActiveBg: "bg-[#e8f3ec] border-transparent",
  folderOpenBg: "border-transparent",
  indicator: "before:bg-[#2f8a5f] before:shadow-none",
  glowBg: "bg-transparent",
  footerBg: "bg-white border-[#eef0ee]",
  footerGlow: "bg-transparent",
  themeIcon: "text-[#6b7670]",
  themeActiveBorder: "border-[#0e2a20]",
  roleBadge: "bg-[#f3f6f4] text-[#0e2a20]",
  roleLabel: "text-[#6b7670]",
  searchBg: "bg-[#f5f7f6]",
  searchBorder: "border border-[#e3e7e5]",
  searchFocus: "focus:bg-white focus:border-[#0e2a20] focus:ring-4 focus:ring-[#0e2a20]/10",
  searchPlaceholder: "placeholder:text-[#a3aca7]",
};

const DARK_PASTEL_BASE: ThemeColor = {
  bg: "bg-[#34463f]",
  baseText: "text-white",
  borderBase: "border-white/10",
  logoText: "text-white",
  toggleBtn: "bg-white/10 border-white/15 text-white hover:bg-white/20 hover:border-white/30",
  glowText: "text-white",
  activeText: "text-white",
  activeBg: "bg-white/15",
  activeBorder: "border-white/30",
  hoverBg: "hover:bg-white/10",
  hoverText: "group-hover:text-white",
  mutedText: "text-white/75",
  folderActiveBg: "bg-white/15 border-white/20",
  folderOpenBg: "border-white/20",
  indicator: "before:bg-white before:shadow-none",
  glowBg: "bg-transparent",
  footerBg: "bg-black/10 border-white/10",
  footerGlow: "bg-transparent",
  themeIcon: "text-white/75",
  themeActiveBorder: "border-white",
  roleBadge: "bg-white/10 text-white",
  roleLabel: "text-white/65",
  searchBg: "bg-white/10",
  searchBorder: "border border-white/15",
  searchFocus: "focus:bg-white/15 focus:border-white/35 focus:ring-1 focus:ring-white/20",
  searchPlaceholder: "placeholder:text-white/50",
};

const THEME_COLORS: Record<ThemeKey, ThemeColor> = {
  light: PASTEL_LIGHT,
  emerald: {
    ...DARK_PASTEL_BASE,
    bg: "bg-[#0e2a20]",
    toggleBtn: "bg-[#143a2c] border-white/20 text-white hover:bg-[#1b4736] hover:border-white/35",
    activeBg: "bg-white/12",
    hoverBg: "hover:bg-white/[0.07]",
    folderActiveBg: "bg-white/10 border-transparent",
    folderOpenBg: "border-transparent",
    indicator: "before:bg-[#5fbf8c] before:shadow-none",
    footerBg: "bg-[#0b2219] border-white/10",
    themeActiveBorder: "border-white",
    roleBadge: "bg-white/10 text-white",
    searchBg: "bg-white/[0.07]",
    searchFocus: "focus:bg-white/10 focus:border-white/30 focus:ring-1 focus:ring-white/20",
  },
  blue: {
    ...DARK_PASTEL_BASE,
    bg: "bg-[#344f68]",
    toggleBtn: "bg-[#405f7a] border-white/20 text-white hover:bg-[#4a6c88] hover:border-white/35",
    activeBg: "bg-[#43617b]",
    activeBorder: "border-[#8aa8c1]",
    hoverBg: "hover:bg-[#3d5a74]",
    folderActiveBg: "bg-[#405d77] border-[#718ca5]",
    folderOpenBg: "border-[#829db5]",
    indicator: "before:bg-[#d7e8f6] before:shadow-none",
    footerBg: "bg-[#2e455a] border-white/10",
    themeActiveBorder: "border-[#d7e8f6]",
    roleBadge: "bg-[#405f7a] text-white border border-[#718ca5]",
    searchBg: "bg-[#405a71]",
    searchFocus: "focus:bg-[#496783] focus:border-[#a5bfd4] focus:ring-1 focus:ring-[#91aec5]/40",
  },
  purple: {
    ...DARK_PASTEL_BASE,
    bg: "bg-[#4d3e5b]",
    toggleBtn: "bg-[#5d4d6c] border-white/20 text-white hover:bg-[#6a587a] hover:border-white/35",
    activeBg: "bg-[#5f5070]",
    activeBorder: "border-[#a493b5]",
    hoverBg: "hover:bg-[#594967]",
    folderActiveBg: "bg-[#594967] border-[#887697]",
    folderOpenBg: "border-[#a090ad]",
    indicator: "before:bg-[#e5d8f0] before:shadow-none",
    footerBg: "bg-[#403449] border-white/10",
    themeActiveBorder: "border-[#e5d8f0]",
    roleBadge: "bg-[#5d4d6c] text-white border border-[#887697]",
    searchBg: "bg-[#574765]",
    searchFocus: "focus:bg-[#645371] focus:border-[#b5a5c3] focus:ring-1 focus:ring-[#a291b2]/40",
  },
  rose: {
    ...DARK_PASTEL_BASE,
    bg: "bg-[#5a3b46]",
    toggleBtn: "bg-[#6c4a56] border-white/20 text-white hover:bg-[#7a5360] hover:border-white/35",
    activeBg: "bg-[#704f5b]",
    activeBorder: "border-[#b38b97]",
    hoverBg: "hover:bg-[#63434e]",
    folderActiveBg: "bg-[#674752] border-[#9a6f7b]",
    folderOpenBg: "border-[#ad8390]",
    indicator: "before:bg-[#f1d9df] before:shadow-none",
    footerBg: "bg-[#4a3039] border-white/10",
    themeActiveBorder: "border-[#f1d9df]",
    roleBadge: "bg-[#6c4a56] text-white border border-[#9a6f7b]",
    searchBg: "bg-[#63434e]",
    searchFocus: "focus:bg-[#754f5c] focus:border-[#c39aa5] focus:ring-1 focus:ring-[#b68b98]/40",
  },
  slate: {
    ...DARK_PASTEL_BASE,
    bg: "bg-[#454e59]",
    toggleBtn: "bg-[#56616d] border-white/20 text-white hover:bg-[#626e7b] hover:border-white/35",
    activeBg: "bg-[#5d6773]",
    activeBorder: "border-[#9aa6b2]",
    hoverBg: "hover:bg-[#515b66]",
    folderActiveBg: "bg-[#535e69] border-[#818d98]",
    folderOpenBg: "border-[#939faa]",
    indicator: "before:bg-[#e1e8ed] before:shadow-none",
    footerBg: "bg-[#39414a] border-white/10",
    themeActiveBorder: "border-[#e1e8ed]",
    roleBadge: "bg-[#56616d] text-white border border-[#818d98]",
    searchBg: "bg-[#4d5863]",
    searchFocus: "focus:bg-[#596572] focus:border-[#a6b1bc] focus:ring-1 focus:ring-[#96a2ae]/40",
  },
};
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
}

export function Sidebar({ userRole = 'wali_kelas', userRoles, fiturAkses, sidebarGroups = [], isCollapsed, toggleSidebar, isMobileOpen = false, onMobileClose }: SidebarProps) {
  const pathname = usePathname();
  const [theme, setTheme] = useState<ThemeKey>('light');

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

    return (
      <div style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }} className={cn("flex flex-col h-full w-full relative transition-colors duration-500", c.baseText, c.bg)}>

        {/* ── HEADER: judul "Layanan" (identitas pesantren ada di halaman, bukan di sini) ── */}
        <div className={cn(
          "flex items-center shrink-0 relative w-full",
          collapsed ? "h-16 justify-center" : "h-16 px-5"
        )}>
          {collapsed ? (
            <SquaresFour className={cn("w-5 h-5", c.activeText)} aria-label="Layanan" />
          ) : (
            <h2 className={cn("text-[20px] font-extrabold tracking-[-0.01em]", c.activeText)}>Layanan</h2>
          )}
          {mobile && (
            <button
              onClick={onMobileClose}
              className={cn("absolute right-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full transition-colors", c.mutedText, c.hoverBg)}
              aria-label="Tutup menu"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* ── PINNED: Cari Menu + Item Standalone ── */}
        {!collapsed && (
          <div className="px-3 pb-2 shrink-0">
            <div className="relative">
              <MagnifyingGlass className={cn("absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4", c.mutedText)} />
              <input
                type="text"
                placeholder="Cari menu"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={cn(
                  "w-full h-10 pl-9 pr-8 text-[13px] rounded-xl outline-none transition-all duration-200",
                  c.searchPlaceholder,
                  c.searchBg,
                  c.baseText,
                  c.searchBorder,
                  c.searchFocus
                )}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className={cn("absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5", c.mutedText, c.hoverBg, c.activeText)}
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── NAV — grup menu (scrollable) ── */}
        <nav className="flex-1 px-3 pt-1 space-y-0.5 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-transparent hover:[&::-webkit-scrollbar-thumb]:bg-white/20 transition-colors pb-6">
          {groupedMenu.map(({ group, label, items }) => {

            // Item standalone (top-level, tanpa folder)
            if (group === '_standalone') {
              return items.map((fitur) => {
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
                        "w-full flex items-center transition-colors duration-200 group relative outline-none rounded-xl overflow-hidden active:scale-[0.99] motion-reduce:transition-none",
                        collapsed ? "justify-center p-2.5 mb-1" : "justify-start px-3 h-10",
                        isActive
                          ? `${c.activeBg} ${c.activeText} font-semibold`
                          : `${c.mutedText} ${c.hoverBg} ${c.hoverText}`
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className={cn(
                          "flex-shrink-0 transition-colors duration-200 w-[18px] h-[18px]",
                          isActive ? c.activeText : `${c.mutedText} ${c.hoverText}`
                        )} />
                        {!collapsed && (
                          <span className={cn(
                            "text-[13px] transition-colors duration-200",
                            isActive ? c.activeText : `${c.mutedText} ${c.hoverText}`
                          )}>
                            {getMenuTitle(fitur.title)}
                          </span>
                        )}
                      </div>
                    </Link>
                  </div>
                );
              });
            }

            const GroupIcon = GROUP_ICON[group] ?? getIcon('Settings');
            const isOpen = searching || !!openFolders[group];
            const hasActiveChild = items.some(i => i.href === activeHref);

            return (
              <div key={group} className="animate-in fade-in slide-in-from-left-2 duration-500">
                <button
                  onClick={() => toggleFolder(group)}
                  className={cn(
                    "w-full flex items-center transition-colors duration-200 group relative outline-none rounded-xl active:scale-[0.99] motion-reduce:transition-none",
                    collapsed ? "justify-center p-2.5 mb-1" : "justify-between px-3 h-10",
                    hasActiveChild && !isOpen && isCollapsed
                      ? `${c.folderActiveBg} ${c.activeText}`
                      : `${c.mutedText} ${c.hoverBg} ${c.hoverText}`,
                    isOpen && !collapsed ? c.activeText : ""
                  )}
                >
                  <div className="flex items-center gap-3">
                    <GroupIcon className={cn(
                      "flex-shrink-0 transition-colors duration-200 w-[18px] h-[18px]",
                      hasActiveChild ? c.glowText : `opacity-80 ${c.hoverText} group-hover:opacity-100`
                    )} />
                    {!collapsed && (
                      <span className={cn(
                        "font-semibold text-[13px] transition-colors",
                        hasActiveChild || isOpen ? c.activeText : `${c.mutedText} ${c.hoverText}`
                      )}>
                        {label}
                      </span>
                    )}
                  </div>
                  {!collapsed && (
                    <div className={cn(
                      "transition-transform duration-300",
                      hasActiveChild ? c.activeText : `opacity-40 ${c.hoverText} group-hover:opacity-100`,
                      isOpen ? "rotate-180" : "rotate-0"
                    )}>
                      <ChevronDown size={14} />
                    </div>
                  )}
                </button>

                {!collapsed && (
                  <div className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-300 ease-in-out",
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  )}>
                    <div className="min-w-0 overflow-hidden">
                      <div className={cn("ml-[21px] border-l pl-2 py-0.5 space-y-0.5", c.borderBase)}>
                        {items.map((fitur) => {
                          const ItemIcon = getIcon(fitur.icon);
                          const isActive = activeHref === fitur.href;
                          return (
                            <Link
                              key={fitur.href}
                              href={fitur.href}
                              prefetch={true}
                              onClick={mobile ? navigateFromDrawer : undefined}
                      replace={mobile}
                              className={cn(
                                "flex items-center px-2.5 h-9 rounded-lg text-[13px] transition-colors duration-200 relative group overflow-hidden active:scale-[0.99] motion-reduce:transition-none",
                                isActive
                                  ? `${c.activeText} ${c.activeBg} font-semibold`
                                  : `${c.mutedText} ${c.hoverBg} group-hover:opacity-100 font-medium`
                              )}
                            >
                              <ItemIcon className={cn(
                                "w-4 h-4 mr-2.5 flex-shrink-0 transition-opacity duration-200",
                                isActive ? `opacity-100 ${c.activeText}` : "opacity-70 group-hover:opacity-100"
                              )} />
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
        </nav>

        {/* ── FOOTER: peran + tema ── */}
        {!collapsed && (
          <div className={cn("px-4 py-3 border-t shrink-0 flex items-center justify-between gap-3", c.footerBg)}>
            <div className="min-w-0">
              <span className={cn("block text-[11px] font-medium", c.roleLabel)}>Peran</span>
              <span className={cn("block truncate text-[12.5px] font-semibold", c.activeText)} title={roleLabels.join(', ')}>
                {roleLabels.slice(0, 2).join(', ')}{roleLabels.length > 2 ? ` +${roleLabels.length - 2}` : ''}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Tema sidebar">
              {(Object.keys(THEME_COLORS) as ThemeKey[]).map(t => (
                <button
                  key={t}
                  onClick={() => changeTheme(t)}
                  title={t.charAt(0).toUpperCase() + t.slice(1)}
                  aria-label={'Tema ' + t}
                  aria-pressed={theme === t}
                  className={cn(
                    "w-3.5 h-3.5 rounded-full border transition-transform duration-200 active:scale-95 motion-reduce:transition-none",
                    theme === t ? "outline outline-2 outline-offset-2 outline-current" : "opacity-80 hover:opacity-100 hover:scale-110",
                    t === 'light' ? 'border-[#d5dbd8]' : 'border-transparent'
                  )}
                  style={{
                    backgroundColor:
                      t === 'light'   ? '#ffffff' :
                      t === 'emerald' ? '#0e2a20' :
                      t === 'blue'    ? '#344f68' :
                      t === 'purple'  ? '#4d3e5b' :
                      t === 'rose'    ? '#5a3b46' : '#454e59'
                  }}
                />
              ))}
            </div>
          </div>
        )}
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
        "no-print hidden md:flex flex-col fixed inset-y-0 z-50 border-r transition-all duration-300 ease-in-out", c.borderBase,
        isCollapsed ? "w-16" : "w-60"
      )}>
        {renderNavContent()}

        {/* Tombol collapse (desktop) */}
        <button
          onClick={toggleSidebar}
          className={cn(
            "absolute -right-3.5 top-[18px] flex items-center justify-center w-7 h-7 rounded-full border shadow-sm transition-all duration-300 z-50 hidden md:flex opacity-70 hover:opacity-100",
            c.toggleBtn
          )}
          title={isCollapsed ? "Perlebar Sidebar" : "Lipat Sidebar"}
        >
          {isCollapsed ? <ChevronRight size={14} className="ml-0.5" /> : <ChevronLeft size={14} className="mr-0.5" />}
        </button>
      </div>

      {/* Drawer mobile */}
      <div className={cn(
        "no-print fixed inset-y-0 left-0 z-50 w-[280px] overflow-hidden rounded-r-3xl pb-[var(--sab)] pt-[var(--sat)] shadow-2xl transform transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] md:hidden", c.bg,
        isMobileOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        {renderNavContent(true)}
      </div>
    </>
  );
}
