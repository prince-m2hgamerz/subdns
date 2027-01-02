"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Globe,
  Activity,
  Key,
  Settings,
  ChevronLeft,
  Shield,
  Bug,
  BookOpen,
  Zap,
  BarChart3,
  HeartPulse,
  RefreshCw,
  Receipt,
  Code2,
  Bot,
  LifeBuoy,
  Lock,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { useState } from "react";

const links = [
  { href: "/dashboard", icon: LayoutDashboard, label: "Overview" },
  { href: "/dashboard/subdomains", icon: Globe, label: "Subdomains" },
  { href: "/dashboard/ddns", icon: RefreshCw, label: "Dynamic DNS" },
  { href: "/dashboard/stale-records", icon: Clock, label: "Stale Records" },
  { href: "/dashboard/domains", icon: Globe, label: "Custom Domains" },
  { href: "/dashboard/activity", icon: Activity, label: "Activity" },
  { href: "/dashboard/analytics", icon: BarChart3, label: "DNS Analytics" },
  { href: "/dashboard/uptime", icon: HeartPulse, label: "Uptime" },
  { href: "/dashboard/certificates", icon: Lock, label: "TLS Certificates" },
  { href: "/dashboard/billing", icon: Receipt, label: "Billing" },
  { href: "/dashboard/api-keys", icon: Key, label: "API Keys" },
  { href: "/dashboard/settings", icon: Settings, label: "Settings" },
  { href: "/developer", icon: Code2, label: "Developer" },
  { href: "/dashboard/ai-assistant", icon: Bot, label: "AI Assistant" },
  { href: "/dashboard/upgrade", icon: Zap, label: "Upgrade" },
  { href: "/dashboard/tutorials", icon: BookOpen, label: "Tutorials" },
  { href: "/dashboard/reports", icon: Bug, label: "My Reports" },
  { href: "/dashboard/support", icon: LifeBuoy, label: "Support" },
  { href: "/verify", icon: Shield, label: "Certificate Verify" },
];

export function Sidebar({
  isAdmin,
  mobileOpen,
  onClose,
}: {
  isAdmin: boolean;
  mobileOpen?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] md:hidden" onClick={onClose} />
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
          {!collapsed ? (
            <Logo />
          ) : (
            <Link
              href="/dashboard"
              className="mx-auto flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"
              aria-label="SubDNS Dashboard"
            >
              <Globe className="h-4 w-4" />
            </Link>
          )}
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
          {isAdmin && (
            <Link
              href="/admin"
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                pathname.startsWith("/admin")
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <Shield className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Admin</span>}
            </Link>
          )}

          {links.map((link) => {
            const isActive =
              link.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname.startsWith(link.href);

            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-primary text-primary-foreground font-medium"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <link.icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{link.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-2.5">
          <Link
            href="/"
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
              collapsed && "justify-center",
            )}
          >
            <ChevronLeft className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Back to site</span>}
          </Link>
        </div>
      </aside>
    </>
  );
}
