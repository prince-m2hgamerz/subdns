"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  Activity,
  Code2,
  Globe,
  Lock,
  Network,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Reveal } from "@/components/motion/reveal";

gsap.registerPlugin(ScrollTrigger);

const CAPABILITIES = [
  { label: "Instant Subdomains", icon: Globe, accent: "#3186ff" },
  { label: "All DNS Records", icon: Network, accent: "#2563eb" },
  { label: "Cloudflare Proxy", icon: ShieldCheck, accent: "#3186ff" },
  { label: "Automatic SSL", icon: Lock, accent: "#16a34a" },
  { label: "SubDNS CLI", icon: Terminal, accent: "#121317" },
  { label: "REST API", icon: Code2, accent: "#3186ff" },
  { label: "Dynamic DNS", icon: RefreshCw, accent: "#0284c7" },
  { label: "Uptime Alerts", icon: Activity, accent: "#3186ff" },
];

const ALL_ITEMS = [...CAPABILITIES, ...CAPABILITIES.slice(0, 4)];

export function CapabilityWave() {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (prefersReduced) return;

    const section = sectionRef.current;
    const track = trackRef.current;
    if (!section || !track) return;

    const ctx = gsap.context(() => {
      const nodes = gsap.utils.toArray<HTMLElement>(".agy-wave-node");
      nodes.forEach((node, index) => {
        const sineY = Math.sin(index * 0.72) * 18;
        gsap.set(node, { y: sineY });
        gsap.to(node, {
          y: sineY - 12,
          duration: 2.6 + (index % 3) * 0.45,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
          delay: index * 0.14,
        });
      });

      gsap.fromTo(
        track,
        { x: 40 },
        {
          x: -180,
          ease: "none",
          scrollTrigger: {
            trigger: section,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.9,
          },
        },
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label="Core infrastructure capabilities"
      className="relative overflow-hidden py-14 sm:py-20 lg:py-24"
    >
      {/* Floating sine-wave capability medallions */}
      <div
        className="relative mx-auto max-w-[1600px] overflow-hidden py-8"
        style={{
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, #000 8%, #000 92%, transparent 100%)",
          maskImage:
            "linear-gradient(to right, transparent 0%, #000 8%, #000 92%, transparent 100%)",
        }}
      >
        <div
          ref={trackRef}
          className="flex w-max items-center gap-5 px-6 sm:gap-8 sm:px-12"
        >
          {ALL_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={`${item.label}-${idx}`}
                className="agy-wave-node agy-frosted-card group flex h-[74px] w-[74px] shrink-0 flex-col items-center justify-center rounded-full sm:h-[98px] sm:w-[98px]"
                title={item.label}
              >
                <Icon className="h-6 w-6 text-[#3186ff] transition-transform duration-300 group-hover:scale-110 sm:h-7 sm:w-7" />
                <span className="sr-only">{item.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Editorial headline below wave */}
      <Reveal className="mx-auto mt-6 max-w-3xl px-4 text-center sm:mt-8 sm:px-6">
        <h2 className="text-balance text-2xl font-medium tracking-[-0.025em] text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.12]">
          Built for DNS speed, control, and developer automation
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Manage A, AAAA, CNAME, MX, TXT, and NS records visually or via REST
          API, CLI, TypeScript SDK, and webhooks — backed by Cloudflare edge
          routing.
        </p>
      </Reveal>
    </section>
  );
}
