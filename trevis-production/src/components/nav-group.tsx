import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import type { SidebarNavGroup } from "@/components/app-shared";

/**
 * One labelled group in the side rail. The current screen is a lit pane with a
 * hairline of the accent on its leading edge; the rest are quiet words.
 */
export function NavGroup({ label, items }: SidebarNavGroup) {
  return (
    <SidebarGroup className="py-1.5">
      {label && (
        <SidebarGroupLabel className="h-7 px-3 text-[11px] font-light tracking-[0.02em] text-muted-foreground">
          {label}
        </SidebarGroupLabel>
      )}
      <SidebarMenu className="gap-0.5">
        {items.map((item) => (
          <SidebarMenuItem key={item.title}>
            <SidebarMenuButton
              asChild
              isActive={item.isActive}
              tooltip={item.title}
              className={[
                "relative h-10 gap-3 rounded-xl px-3 text-[14px] font-light text-foreground/70 transition-colors duration-300",
                "hover:bg-foreground/6 hover:text-foreground active:bg-foreground/8",
                "data-[active=true]:bg-[var(--chip-active)] data-[active=true]:font-medium data-[active=true]:text-foreground data-[active=true]:shadow-[var(--chip-active-shadow)]",
                // The icon takes the accent when its screen is open, and leans in on hover.
                "[&>svg]:size-[18px] [&>svg]:transition-[color,transform] [&>svg]:duration-300",
                "hover:[&>svg]:translate-x-0.5 hover:[&>svg]:text-glow-ink data-[active=true]:[&>svg]:text-glow-ink",
              ].join(" ")}
            >
              <a href={item.path} aria-current={item.isActive ? "page" : undefined}>
                {item.isActive && (
                  <span
                    aria-hidden
                    className="absolute left-0 top-1/2 h-4 w-px -translate-y-1/2 bg-glow-ink shadow-[0_0_8px_1px_var(--glow)] group-data-[collapsible=icon]:hidden"
                  />
                )}
                {item.icon}
                <span>{item.title}</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
