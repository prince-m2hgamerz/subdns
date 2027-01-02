"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Globe,
  Server,
  Lock,
  Activity,
  BarChart3,
  Settings,
  Shield,
  ShieldCheck,
  ShieldAlert,
  LifeBuoy,
  Menu,
  X,
  ArrowLeft,
  Bug,
  DollarSign,
  CreditCard,
  HeartPulse,
  MessageSquare,
  Mail,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";

const navItems = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/emails", label: "Email System", icon: Mail },
  { href: "/admin/kyc", label: "KYC Verifications", icon: UserCheck },
  { href: "/admin/subdomains", label: "Subdomains", icon: Globe },
  { href: "/admin/dns", label: "DNS Records", icon: Server },
  { href: "/admin/domains", label: "Domains", icon: Server },
  { href: "/admin/verifications", label: "Verifications", icon: ShieldCheck },
  { href: "/admin/reserved", label: "Reserved Names", icon: Lock },
  { href: "/admin/activity", label: "Activity", icon: Activity },
  { href: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/admin/uptime", label: "Uptime", icon: HeartPulse },
  { href: "/admin/plans", label: "Plans", icon: DollarSign },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard },
  { href: "/admin/settings", label: "Settings", icon: Settings },
  { href: "/admin/security", label: "Security", icon: Shield },
  { href: "/admin/abuse", label: "Abuse", icon: ShieldAlert },
  { href: "/admin/contact", label: "Contact", icon: MessageSquare },
  { href: "/admin/reports", label: "Reports", icon: Bug },
  { href: "/admin/support", label: "Support", icon: LifeBuoy },
  { href: "/verify", label: "Certificate Verify", icon: ShieldCheck },
];

export default function AdminSidebar({
  userName,
  userEmail,
}: {
  userName?: string | null;
  userEmail?: string | null;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (href: string) => {
    if (href === "/admin") return pathname === "/admin";
    return pathname.startsWith(href);
  };

  return (
    <>
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur-md lg:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-foreground transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle admin navigation"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <Link href="/admin" className="flex items-center gap-2">
            <Logo href={null} />
            <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              Admin
            </span>
          </Link>
        </div>
      </div>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-foreground/20 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={cn(
          "flex w-64 shrink-0 flex-col border-r border-border bg-surface text-foreground transition-transform duration-200",
          "fixed inset-y-0 left-0 z-40 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <Link href="/admin" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
            <Logo href={null} />
            <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              Admin
            </span>
          </Link>
        </div>

        <nav aria-label="Admin navigation" className="flex-1 overflow-y-auto px-3 py-4">
          <div className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
                  )}
                >
                  <Icon size={16} />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="border-t border-border px-4 py-4">
          <Link
            href="/dashboard"
            className="mb-3 flex items-center gap-2 px-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft size={15} />
            Back to Dashboard
          </Link>
          <div className="flex items-center gap-3 rounded-2xl bg-surface-subtle px-3 py-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium uppercase text-primary-foreground">
              {(userName || userEmail || "A")[0]}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{userName || "Admin"}</p>
              {userEmail && (
                <p className="truncate text-xs text-muted-foreground">{userEmail}</p>
              )}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
