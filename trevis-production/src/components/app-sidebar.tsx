"use client";

import { useMemo, type CSSProperties } from "react";
import { ArrowUpRightIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";
import { navGroups } from "@/components/app-shared";
import { NavGroup } from "@/components/nav-group";
import { useNav } from "@/lib/propnest-nav";
import { BRAND_NAME } from "@/lib/brand";
import { usePortfolioAttention } from "@/components/propnest/coverage-context";
import { Meter } from "@/components/glass/parts";

/** The brand mark: a roofline drawn in one hairline, with a lit window. */
function BrandMark() {
  return (
    <span
      aria-hidden
      className="glass-card flex size-9 shrink-0 items-center justify-center !rounded-[0.8rem]"
    >
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 11.2 12 4l8.5 7.2" />
        <path d="M5.75 9.6V19.5h12.5V9.6" />
        <circle cx="12" cy="14.25" r="1.6" fill="var(--glow-ink)" stroke="none" />
      </svg>
    </span>
  );
}

/** What needs doing today, pinned to the foot of the rail. */
function FollowUpNote() {
  const { count, statusCounts, loading } = usePortfolioAttention();
  if (loading && statusCounts.total === 0) return null;
  const covered = statusCounts.CURRENT + statusCounts.EXPIRING_SOON;
  const share = statusCounts.total > 0 ? Math.round((covered / statusCounts.total) * 100) : 0;
  return (
    <div
      className="glass-card mx-1 p-4 group-data-[collapsible=icon]:hidden"
      // Lit from its top corner in the accent, like a card under a lamp.
      style={{ "--lit": 1.3, "--mx": "100%", "--my": "0%", "--wash": "7%" } as CSSProperties}
    >
      <p className="text-[15px] leading-snug text-foreground">
        {count === 0 ? "No one to follow up today" : `${count} tenant${count === 1 ? "" : "s"} to follow up`}
      </p>
      <p className="mt-1 text-xs font-light text-muted-foreground">
        {share}% of tenants are paid ahead
      </p>
      <Meter className="mt-3" value={share} label="Tenants paid ahead" />
      <a
        href="#finance"
        className="mt-4 flex h-9 items-center justify-center gap-1.5 rounded-full bg-primary text-xs text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        Open Finance
        <ArrowUpRightIcon className="size-3.5" />
      </a>
    </div>
  );
}

export function AppSidebar() {
  const { screen } = useNav();

  // Sidebar items stay plain anchors so the shell's hashchange listener picks
  // up the click and switches screens.
  const groups = useMemo(
    () =>
      navGroups.map((g) => ({
        ...g,
        items: g.items.map((it) => ({ ...it, isActive: it.screen === screen })),
      })),
    [screen],
  );

  return (
    <Sidebar className="p-3 pr-1.5" collapsible="icon" variant="floating">
      <SidebarHeader className="px-4 pb-1 pt-5 group-data-[collapsible=icon]:px-[5px]">
        <a
          href="#dashboard"
          className="flex items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <BrandMark />
          <span className="text-[1.3rem] font-medium tracking-[-0.03em] text-foreground group-data-[collapsible=icon]:hidden">
            {BRAND_NAME}
          </span>
        </a>
      </SidebarHeader>
      <SidebarContent className="scroll-glass gap-0 px-2 pt-2 group-data-[collapsible=icon]:px-0">
        {groups.map((group, index) => (
          <NavGroup key={`sidebar-group-${index}`} {...group} />
        ))}
      </SidebarContent>
      <SidebarFooter className="gap-3 p-3">
        <FollowUpNote />
        <p className="px-2 text-[11px] font-light text-muted-foreground group-data-[collapsible=icon]:hidden">
          © {new Date().getFullYear()} {BRAND_NAME}
        </p>
      </SidebarFooter>
    </Sidebar>
  );
}
