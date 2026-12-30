"use client";

import { useState } from "react";
import { Sidebar } from "./sidebar";
import { DashboardNavbar } from "./navbar";

export function DashboardShell({
  children,
  isAdmin,
}: {
  children: React.ReactNode;
  isAdmin: boolean;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex h-dvh overflow-hidden bg-surface md:h-screen">
      <Sidebar isAdmin={isAdmin} mobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DashboardNavbar onMobileToggle={() => setSidebarOpen((v) => !v)} />
        <main className="min-h-0 flex-1 overflow-y-auto bg-background p-4 sm:p-6 lg:p-8">
          <div className="mx-auto flex min-h-full max-w-6xl flex-col">{children}</div>
        </main>
      </div>
    </div>
  );
}
