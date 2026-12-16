import type { CSSProperties, ReactNode } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AppHeader } from "@/components/app-header";
import { AppSidebar } from "@/components/app-sidebar";
import { HouseBackdrop } from "@/components/glass/room-backdrop";
import { usePointerGlass } from "@/components/glass/pointer-glass";

/**
 * The frame: a room photo, and three sheets of glass floating in front of it —
 * the side rail, the top bar and the main pane. The page itself never scrolls;
 * the main pane does, so the glass stays put while its contents move.
 */
export function AppShell({ children }: { children: ReactNode }) {
  usePointerGlass();
  return (
    <SidebarProvider
      className="h-svh min-h-0 overflow-hidden"
      style={{ "--sidebar-width": "15.5rem", "--sidebar-width-icon": "3.25rem" } as CSSProperties}
    >
      <HouseBackdrop />
      <AppSidebar />
      <SidebarInset className="h-svh min-w-0 gap-3 bg-transparent p-3 md:pl-1.5">
        <AppHeader />
        <div className="glass-sheet min-h-0 flex-1 overflow-hidden">
          <div
            id="app-scroll"
            className="scroll-glass h-full overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6 lg:px-8 lg:py-7"
          >
            <div className="mx-auto flex min-h-full w-full max-w-[92rem] flex-col">{children}</div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
