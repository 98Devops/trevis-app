import { CustomSidebarTrigger } from "@/components/custom-sidebar-trigger";
import { BackButton } from "@/components/back-button";
import { NavUser } from "@/components/nav-user";
import { ThemeToggle } from "@/components/propnest/theme-toggle";
import { NotificationsBell } from "@/components/propnest/notifications-bell";
import { TenantSearch } from "@/components/glass/tenant-search";

/** The top bar: a strip of glass with search on the left, the person on the right. */
export function AppHeader() {
  return (
    <header className="glass-sheet z-30 flex h-16 shrink-0 items-center justify-between gap-3 !rounded-[1.4rem] px-3 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <CustomSidebarTrigger />
        <BackButton />
        <TenantSearch />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <NotificationsBell />
        <NavUser />
      </div>
    </header>
  );
}
