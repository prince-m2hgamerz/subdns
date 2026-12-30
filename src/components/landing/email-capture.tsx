"use client";

import { useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  CheckCircle2,
  Globe,
  Loader2,
  Sparkles,
  Terminal,
} from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { cn } from "@/lib/utils";

const TOPICS = [
  { id: "all", label: "All updates", icon: Sparkles },
  { id: "dashboard", label: "SubDNS App", icon: Globe },
  { id: "cli", label: "SubDNS CLI", icon: Terminal },
  { id: "guides", label: "DNS Guides", icon: BookOpen },
] as const;

export function EmailCapture() {
  const [email, setEmail] = useState("");
  const [selectedTopics, setSelectedTopics] = useState<string[]>(["all"]);
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [status, setStatus] = useState<
    "idle" | "submitting" | "success" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState("");

  function toggleTopic(topicId: string) {
    if (topicId === "all") {
      setSelectedTopics(["all"]);
      return;
    }

    setSelectedTopics((prev) => {
      const withoutAll = prev.filter((t) => t !== "all");
      if (withoutAll.includes(topicId)) {
        const next = withoutAll.filter((t) => t !== topicId);
        return next.length === 0 ? ["all"] : next;
      }
      return [...withoutAll, topicId];
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    if (!consentAccepted) {
      setStatus("error");
      setErrorMessage("Please accept the Terms and Privacy Policy first.");
      return;
    }

    setStatus("submitting");
    setErrorMessage("");

    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          topics: selectedTopics,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        setStatus("error");
        setErrorMessage(data.error || "Please enter a valid email address.");
        return;
      }

      setStatus("success");
      setEmail("");
    } catch {
      setStatus("error");
      setErrorMessage("Network error. Please try again.");
    }
  }

  return (
    <section
      id="newsletter"
      aria-label="SubDNS Newsletter Subscription"
      className="relative py-16 sm:py-24 lg:py-28"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
        {/* Frameless Antigravity newsletter surface */}
        <Reveal className="mx-auto max-w-[780px] text-center">
          <h2 className="text-balance text-3xl font-medium tracking-[-0.02em] text-foreground sm:text-4xl lg:text-[2.5rem]">
            Stay updated with SubDNS
          </h2>
          <p className="mx-auto mt-3 max-w-[48ch] text-base leading-relaxed text-[#171a21]">
            Get the latest product updates, releases, and feature drops.
          </p>

          {status === "success" ? (
            <div
              role="status"
              aria-live="polite"
              className="mx-auto mt-8 inline-flex items-center gap-2.5 rounded-full border border-[#0f173a]/20 bg-white px-5 py-3 text-sm font-medium text-foreground shadow-sm"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3186ff]" />
              <span>
                Subscription confirmed. You are subscribed to SubDNS updates.
              </span>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="mx-auto mt-8 max-w-[732px] space-y-5"
            >
              {/* Antigravity topic pills matching newsletter-card__topics */}
              <div
                role="group"
                aria-label="Newsletter update topics"
                className="flex flex-wrap items-center justify-center gap-2"
              >
                {TOPICS.map((topic) => {
                  const Icon = topic.icon;
                  const active = selectedTopics.includes(topic.id);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => toggleTopic(topic.id)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex h-[34px] items-center justify-center gap-1.5 rounded-full border px-[13px] text-[13px] font-medium transition-colors",
                        active
                          ? "border-[#121317] bg-[#121317] text-white hover:bg-[#2f3034]"
                          : "border-[#0f173a]/58 bg-white text-[#121317] hover:border-[#121317] hover:bg-[#0f173a]/5",
                      )}
                    >
                      {active ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="whitespace-nowrap">{topic.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Capsule input bar */}
              <div className="flex flex-col gap-2 rounded-[20px] border-[1.5px] border-[#0f173a]/42 bg-white p-1.5 transition-colors focus-within:border-[#121317] focus-within:ring-2 focus-within:ring-[#3186ff]/35 sm:flex-row sm:items-center sm:rounded-full">
                <label htmlFor="newsletter-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="newsletter-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="h-11 min-w-0 flex-1 rounded-full bg-transparent px-4 text-[15px] text-[#121317] placeholder:text-[#54575e] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={status === "submitting"}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-[#121317] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#2f3034] disabled:cursor-wait disabled:opacity-55"
                >
                  {status === "submitting" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>
                    {status === "submitting" ? "Subscribing..." : "Subscribe"}
                  </span>
                </button>
              </div>

              {/* Consent row matching Antigravity */}
              <div className="flex justify-center px-1.5">
                <label
                  htmlFor="home-newsletter-consent"
                  className="inline-flex cursor-pointer items-center gap-2 text-xs leading-snug text-[#45474d]"
                >
                  <input
                    id="home-newsletter-consent"
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="h-[15px] w-[15px] shrink-0 accent-[#121317]"
                  />
                  <span>
                    I accept SubDNS{" "}
                    <Link
                      href="/terms"
                      className="text-[#121317] underline underline-offset-2 hover:opacity-75"
                    >
                      Terms
                    </Link>{" "}
                    and{" "}
                    <Link
                      href="/privacy"
                      className="text-[#121317] underline underline-offset-2 hover:opacity-75"
                    >
                      Privacy Policy
                    </Link>
                    . Unsubscribe anytime.
                  </span>
                </label>
              </div>

              {status === "error" && (
                <p role="alert" className="text-xs font-medium text-danger">
                  {errorMessage}
                </p>
              )}
            </form>
          )}
        </Reveal>
      </div>
    </section>
  );
}
