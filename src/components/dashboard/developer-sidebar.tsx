"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Key,
  Webhook,
  BookOpen,
  Terminal,
  Code2,
  Activity,
  ChevronLeft,
  BarChart3,
  Gauge,
  Shield,
  Play,
  Bell,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";

const primaryLinks = [
  { href: "/developer", icon: LayoutDashboard, label: "Overview" },
  { href: "/developer/api-keys", icon: Key, label: "API Keys" },
  { href: "/developer/webhooks", icon: Webhook, label: "Webhooks" },
  { href: "/developer/api-docs", icon: BookOpen, label: "API Docs" },
  { href: "/developer/cli", icon: Terminal, label: "CLI" },
  { href: "/developer/examples", icon: Code2, label: "Code Examples" },
  { href: "/developer/activity", icon: Activity, label: "Activity" },
];

const secondaryLinks = [
  { href: "/developer/api-health", icon: BarChart3, label: "API Health" },
  { href: "/developer/rate-limits", icon: Gauge, label: "Rate Limits" },
  { href: "/developer/sdks", icon: Shield, label: "SDKs & Libraries" },
  { href: "/developer/playground", icon: Play, label: "Playground" },
  { href: "/developer/notifications", icon: Bell, label: "Notifications" },
  { href: "/developer/changelog", icon: FileText, label: "Changelog" },
];

export function DeveloperSidebar({
  mobileOpen,
  onClose,
}: {
  mobileOpen?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  function isActive(href: string) {
    if (href === "/developer") return pathname === "/developer";
    return pathname.startsWith(href);
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] md:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={cn(
          "flex flex-col border-r border-border bg-surface transition-all duration-200 overflow-y-auto",
          "fixed inset-y-0 left-0 z-50 -translate-x-full md:static md:z-auto md:translate-x-0",
          mobileOpen && "translate-x-0",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <Link href="/developer" className="flex items-center gap-2 overflow-hidden">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Code2 className="h-4 w-4" />
            </span>
            {!collapsed && (
              <span className="text-[15px] font-medium tracking-tight text-foreground">
                Developer
              </span>
            )}
          </Link>
          {!collapsed && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center border-b border-border py-2">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
            >
              <ChevronLeft className="h-4 w-4 rotate-180" />
            </Button>
          </div>
        )}

        <nav className="flex-1 space-y-0.5 p-2.5">
          {!collapsed && (
            <div className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-wider text-subtle-foreground">
              Core
            </div>
          )}
          {primaryLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                isActive(link.href)
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <link.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{link.label}</span>}
            </Link>
          ))}

          {!collapsed && (
            <div className="mb-1.5 mt-4 px-3 text-[11px] font-medium uppercase tracking-wider text-subtle-foreground">
              Advanced
            </div>
          )}
          {secondaryLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                isActive(link.href)
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <link.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{link.label}</span>}
            </Link>
          ))}
        </nav>

        <div className="border-t border-border p-2.5">
          <Link
            href="/dashboard"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary",
              collapsed && "justify-center",
            )}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            {!collapsed && <span>User Dashboard</span>}
          </Link>
        </div>
      </aside>
    </>
  );
}
