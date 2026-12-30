"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  Menu,
  X,
  ArrowRight,
  Globe,
  Terminal,
  Code2,
  Package,
  BookOpen,
  Activity,
  Shield,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Users,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";

interface DropdownItem {
  label: string;
  description: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DROPDOWN_MENUS: Record<
  string,
  { intro: string; items: DropdownItem[] }
> = {
  Product: {
    intro: "Everything you need to register, configure, and monitor your subdomains.",
    items: [
      {
        label: "Features",
        description: "Instant subdomains, DNS record types, Cloudflare proxy, and auto SSL.",
        href: "/features",
        icon: Globe,
      },
      {
        label: "Interactive Demo",
        description: "Preview subdomain claiming and live DNS management.",
        href: "/demo",
        icon: LayoutDashboard,
      },
      {
        label: "Subdomain Lookup",
        description: "Verify ownership and live resolution of any m2hio.in domain.",
        href: "/verify",
        icon: Shield,
      },
      {
        label: "Status Page",
        description: "Real-time availability metrics across DNS and edge nodes.",
        href: "/status",
        icon: Activity,
      },
    ],
  },
  Developers: {
    intro: "Automate DNS across CI/CD, terminals, and edge runtimes.",
    items: [
      {
        label: "Documentation",
        description: "Step-by-step guides, tutorials, and platform walkthroughs.",
        href: "/docs",
        icon: BookOpen,
      },
      {
        label: "REST API",
        description: "Programmatic DNS, webhooks, DDNS, and API key endpoints.",
        href: "/docs/api",
        icon: Code2,
      },
      {
        label: "SubDNS CLI",
        description: "Deploy and manage records directly from your terminal.",
        href: "/docs/cli",
        icon: Terminal,
      },
      {
        label: "TypeScript SDK",
        description: "Type-safe client for Node.js, Bun, Edge, and browser apps.",
        href: "/docs/sdk",
        icon: Package,
      },
    ],
  },
  Resources: {
    intro: "Release notes, engineering articles, support, and security.",
    items: [
      {
        label: "Blog",
        description: "Deep dives on DNS, Cloudflare proxy, and platform releases.",
        href: "/blog",
        icon: BookOpen,
      },
      {
        label: "Changelog",
        description: "Weekly product updates, API additions, and improvements.",
        href: "/changelog",
        icon: Activity,
      },
      {
        label: "FAQ",
        description: "Answers on free plans, DNS propagation, SSL, and upgrades.",
        href: "/faq",
        icon: HelpCircle,
      },
      {
        label: "Security & Privacy",
        description: "How SubDNS isolates zones, secures tokens, and handles abuse.",
        href: "/security",
        icon: Shield,
      },
    ],
  },
};

export function Navbar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const prefersReduced = useReducedMotion();

  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState<string | null>("Product");
  const [scrollState, setScrollState] = useState({
    atTop: true,
    scrollingUp: false,
  });
  const navRef = useRef<HTMLElement>(null);
  const lastScrollY = useRef(0);
  const closeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedByHoverRef = useRef(false);

  const isHome = pathname === "/";

  useEffect(() => {
    const updateScroll = () => {
      const y = window.scrollY;
      const prev = lastScrollY.current;
      const isTop = y <= 16;

      setScrollState((current) => {
        const nextScrollingUp = isTop
          ? false
          : y < prev - 4
            ? true
            : y > prev + 4
              ? false
              : current.scrollingUp;

        if (
          current.atTop === isTop &&
          current.scrollingUp === nextScrollingUp
        ) {
          return current;
        }
        return { atTop: isTop, scrollingUp: nextScrollingUp };
      });

      lastScrollY.current = y;
    };

    const rafId = requestAnimationFrame(updateScroll);
    window.addEventListener("scroll", updateScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", updateScroll);
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    }
    function handleClickOutside(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleOpen = (key: string, fromHover = false) => {
    if (closeTimeout.current) clearTimeout(closeTimeout.current);
    openedByHoverRef.current = fromHover;
    setOpenMenu(key);
  };

  const handleScheduleClose = () => {
    closeTimeout.current = setTimeout(() => setOpenMenu(null), 150);
  };

  const isAdmin =
    (session?.user as { role?: string } | undefined)?.role === "ADMIN";
  const activeMenu = openMenu ? DROPDOWN_MENUS[openMenu] : null;
  const isNormalHeader =
    Boolean(openMenu || mobileOpen) ||
    (!scrollState.atTop && scrollState.scrollingUp) ||
    (!isHome && scrollState.atTop);

  return (
    <header
      ref={navRef}
      onMouseLeave={handleScheduleClose}
      className={cn(
        "z-40 transition-all duration-300",
        isHome ? "fixed inset-x-0 top-0" : "sticky top-0",
        isNormalHeader
          ? "border-b border-border/80 bg-background/92 backdrop-blur-xl shadow-[0_8px_24px_-18px_rgba(15,23,58,0.16)]"
          : "border-b border-transparent bg-transparent shadow-none backdrop-blur-none",
      )}
    >
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-12">
        <div className="flex items-center gap-7">
          <Logo />

          <nav
            aria-label="Primary Navigation"
            className="hidden items-center gap-1 lg:flex"
          >
            {Object.keys(DROPDOWN_MENUS).map((key) => {
              const isOpen = openMenu === key;
              return (
                <button
                  key={key}
                  type="button"
                  onMouseEnter={() => handleOpen(key, true)}
                  onClick={() => {
                    if (isOpen && openedByHoverRef.current) {
                      openedByHoverRef.current = false;
                      return;
                    }
                    openedByHoverRef.current = false;
                    setOpenMenu(isOpen ? null : key);
                  }}
                  aria-expanded={isOpen}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[14px] font-medium transition-colors duration-200",
                    isOpen
                      ? "bg-[#bbe2ff]/40 text-foreground"
                      : "text-foreground/78 hover:bg-[#bbe2ff]/35 hover:text-foreground",
                  )}
                >
                  {key}
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 opacity-70 transition-transform duration-200",
                      isOpen && "rotate-180 opacity-100",
                    )}
                  />
                </button>
              );
            })}

            <Link
              href="/pricing"
              className={cn(
                "rounded-full px-3 py-1.5 text-[14px] font-medium transition-colors duration-200",
                pathname === "/pricing"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
              )}
            >
              Pricing
            </Link>
            <Link
              href="/enterprise"
              className={cn(
                "rounded-full px-3 py-1.5 text-[14px] font-medium transition-colors duration-200",
                pathname === "/enterprise"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
              )}
            >
              Enterprise
            </Link>
          </nav>
        </div>

        {/* Desktop actions */}
        <div className="hidden items-center gap-2 lg:flex">
          {session ? (
            <>
              <Link
                href="/dashboard"
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                Dashboard
              </Link>
              {isAdmin && (
                <Link
                  href="/admin"
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  <Users className="h-3.5 w-3.5" />
                  Admin
                </Link>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => signOut({ callbackUrl: "/" })}
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link
                href="/auth/login"
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Sign in
              </Link>
              <Link
                href="/auth/register"
                className={buttonVariants({ variant: "primary", size: "sm" })}
              >
                Claim subdomain
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          )}
        </div>

        {/* Mobile controls */}
        <div className="flex items-center gap-1.5 lg:hidden">
          {!session && (
            <Link
              href="/auth/register"
              className={buttonVariants({
                variant: "primary",
                size: "sm",
                className: "hidden xs:inline-flex sm:inline-flex",
              })}
            >
              Get started
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-secondary"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Desktop Mega Dropdown */}
      <AnimatePresence>
        {openMenu && activeMenu && (
          <motion.div
            key={openMenu}
            initial={prefersReduced ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onMouseEnter={() => {
              if (closeTimeout.current) clearTimeout(closeTimeout.current);
            }}
            className="hidden border-t border-border/80 bg-background/95 backdrop-blur-2xl lg:block"
          >
            <div className="mx-auto grid max-w-[1440px] grid-cols-12 gap-8 px-12 py-8">
              <div className="col-span-4 flex flex-col justify-between pr-6">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-[#3186ff]">
                    {openMenu}
                  </p>
                  <p className="mt-2 text-lg font-medium tracking-tight text-foreground">
                    {activeMenu.intro}
                  </p>
                </div>
                <Link
                  href="/docs"
                  onClick={() => setOpenMenu(null)}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  Explore all documentation
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="col-span-8 grid grid-cols-2 gap-3">
                {activeMenu.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpenMenu(null)}
                      className="group flex items-start gap-3.5 rounded-2xl border border-transparent p-3.5 transition-all duration-200 hover:border-border hover:bg-surface"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent transition-transform duration-200 group-hover:scale-105">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 text-[14px] font-medium text-foreground">
                          {item.label}
                          <ArrowRight className="h-3 w-3 -translate-x-1 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
                        </span>
                        <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-border bg-background lg:hidden"
          >
            <div className="space-y-3 px-4 py-5 sm:px-6">
              {Object.entries(DROPDOWN_MENUS).map(([key, section]) => {
                const expanded = mobileExpanded === key;
                return (
                  <div
                    key={key}
                    className="rounded-2xl border border-border/80 bg-surface/60"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setMobileExpanded(expanded ? null : key)
                      }
                      aria-expanded={expanded}
                      className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-foreground"
                    >
                      <span>{key}</span>
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 text-muted-foreground transition-transform duration-200",
                          expanded && "rotate-180",
                        )}
                      />
                    </button>
                    {expanded && (
                      <div className="space-y-1 border-t border-border/60 px-2 py-2">
                        {section.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setMobileOpen(false)}
                              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors hover:bg-secondary/80"
                            >
                              <Icon className="h-4 w-4 shrink-0 text-accent" />
                              <span className="font-medium text-foreground">
                                {item.label}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Link
                  href="/pricing"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  Pricing
                </Link>
                <Link
                  href="/enterprise"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  Enterprise
                </Link>
              </div>

              <div className="flex flex-col gap-2 pt-2">
                {session ? (
                  <>
                    <Link
                      href="/dashboard"
                      onClick={() => setMobileOpen(false)}
                      className={buttonVariants({
                        variant: "primary",
                        className: "w-full",
                      })}
                    >
                      <LayoutDashboard className="h-4 w-4" />
                      Open Dashboard
                    </Link>
                    {isAdmin && (
                      <Link
                        href="/admin"
                        onClick={() => setMobileOpen(false)}
                        className={buttonVariants({
                          variant: "secondary",
                          className: "w-full",
                        })}
                      >
                        Admin Console
                      </Link>
                    )}
                    <Button
                      variant="ghost"
                      className="w-full"
                      onClick={() => {
                        setMobileOpen(false);
                        signOut({ callbackUrl: "/" });
                      }}
                    >
                      Sign out
                    </Button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/auth/register"
                      onClick={() => setMobileOpen(false)}
                      className={buttonVariants({
                        variant: "primary",
                        className: "w-full",
                      })}
                    >
                      Claim your subdomain
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      href="/auth/login"
                      onClick={() => setMobileOpen(false)}
                      className={buttonVariants({
                        variant: "secondary",
                        className: "w-full",
                      })}
                    >
                      Sign in
                    </Link>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
