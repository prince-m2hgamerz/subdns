"use client";

import { useState, useEffect } from "react";

export function Stats() {
  const [data, setData] = useState({
    subdomains: 0,
    dnsRecords: 0,
    users: 0,
    websiteVisits: 0,
  });

  useEffect(() => {
    async function fetchStats() {
      try {
        const res = await fetch("/api/stats/public", { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          setData(json);
        }
      } catch {
        /* silent */
      }
    }
    void fetchStats();
    const interval = setInterval(fetchStats, 15000);
    return () => clearInterval(interval);
  }, []);

  const stats = [
    { label: "Subdomains Created", value: data.subdomains.toLocaleString() },
    { label: "DNS Records Managed", value: data.dnsRecords.toLocaleString() },
    { label: "Active Users", value: data.users.toLocaleString() },
    { label: "Website Visited", value: data.websiteVisits.toLocaleString() },
  ];

  return (
    <section className="section-pad border-t border-border">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-4xl gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="agy-frosted-card rounded-2xl p-8 text-center"
            >
              <div className="text-4xl font-medium tracking-tight text-foreground tabular-nums sm:text-5xl">
                {stat.value}
              </div>
              <div className="mt-2 text-sm text-muted-foreground">
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
