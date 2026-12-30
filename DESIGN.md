---
version: 2.0
name: SubDNS-Light-First-Editorial
description: Light-first, airy, high-whitespace developer platform design system for SubDNS, featuring near-white surfaces, near-black ink typography in DM Sans (medium weight, tight display tracking), pill CTAs, large rounded surfaces, and one pale ambient gradient behind the homepage hero.

colors:
  light:
    canvas: "#ffffff"
    surface: "#f8f9fc"
    surface-subtle: "#f0f2f6"
    surface-elevated: "#ffffff"
    hero-ambient-top: "#e8f3ff"
    hero-ambient-mid: "#f4f9ff"
    ink: "#121317"
    ink-muted: "#45474d"
    ink-subtle: "#6b7280"
    border: "rgba(18, 19, 23, 0.08)"
    border-strong: "rgba(18, 19, 23, 0.14)"
    primary: "#121317"
    primary-foreground: "#ffffff"
    secondary: "#f0f2f6"
    secondary-foreground: "#121317"
    accent: "#2563eb"
    accent-soft: "#edf4ff"
    accent-foreground: "#ffffff"
    success: "#16a34a"
    success-soft: "#ecfdf3"
    warning: "#d97706"
    warning-soft: "#fffbeb"
    danger: "#dc2626"
    danger-soft: "#fef2f2"
    info: "#2563eb"
    info-soft: "#eff6ff"
  dark:
    canvas: "#0b0d12"
    surface: "#12151e"
    surface-subtle: "#191d28"
    surface-elevated: "#161a24"
    hero-ambient-top: "#101b2e"
    hero-ambient-mid: "#0d121d"
    ink: "#f4f6fb"
    ink-muted: "#a1a7b5"
    ink-subtle: "#737a8a"
    border: "rgba(255, 255, 255, 0.10)"
    border-strong: "rgba(255, 255, 255, 0.18)"
    primary: "#f4f6fb"
    primary-foreground: "#121317"
    secondary: "#1c202c"
    secondary-foreground: "#f4f6fb"
    accent: "#5cc6fc"
    accent-soft: "rgba(92, 198, 252, 0.12)"
    accent-foreground: "#0b0d12"
    success: "#4ade80"
    success-soft: "rgba(74, 222, 128, 0.12)"
    warning: "#fbbf24"
    warning-soft: "rgba(251, 191, 36, 0.12)"
    danger: "#f87171"
    danger-soft: "rgba(248, 113, 113, 0.12)"
    info: "#60a5fa"
    info-soft: "rgba(96, 165, 250, 0.12)"

typography:
  sans: "DM Sans, ui-sans-serif, system-ui, -apple-system, sans-serif"
  mono: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
  scale:
    display-hero:
      size: "clamp(2.5rem, 5vw, 4.5rem)"
      weight: 500
      lineHeight: 1.02
      letterSpacing: "-0.025em"
    display-lg:
      size: "clamp(2rem, 3.8vw, 3.375rem)"
      weight: 500
      lineHeight: 1.06
      letterSpacing: "-0.02em"
    display-md:
      size: "clamp(1.75rem, 3vw, 2.625rem)"
      weight: 500
      lineHeight: 1.08
      letterSpacing: "-0.015em"
    display-sm:
      size: "1.5rem"
      weight: 500
      lineHeight: 1.22
      letterSpacing: "-0.01em"
    body-lg:
      size: "1.0625rem"
      weight: 400
      lineHeight: 1.5
    body-md:
      size: "0.9375rem"
      weight: 400
      lineHeight: 1.5
    body-sm:
      size: "0.875rem"
      weight: 400
      lineHeight: 1.45
    caption:
      size: "0.75rem"
      weight: 500
      lineHeight: 1.35

radii:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
  pill: "9999px"

layout:
  navHeight: "56px"
  maxWidth: "1360px"
  pageGutterMobile: "16px"
  pageGutterDesktop: "40px"
  sectionPadY: "clamp(56px, 7vw, 104px)"

elevation:
  surface-flat: "none"
  surface-soft: "0 1px 2px rgba(18, 19, 23, 0.03), 0 12px 32px -12px rgba(18, 19, 23, 0.07)"
  surface-floating: "0 2px 8px rgba(18, 19, 23, 0.06), 0 24px 48px -16px rgba(18, 19, 23, 0.14)"
---

# SubDNS Design System

## Overview

SubDNS uses a light-first, spacious editorial system designed for clarity and calm confidence. Pure white canvases (`#ffffff`) and near-black ink (`#121317`) carry almost the entire visual hierarchy, supported by soft off-white/ice-tinted surfaces (`#f8f9fc`, `#f0f2f6`) and generous whitespace. A single pale radial ambient wash sits behind the homepage hero; all other pages and app surfaces stay clean, crisp, and free of decorative gradients.

A matching dark theme (`#0b0d12` canvas, `#12151e` surfaces, `#f4f6fb` ink) preserves identical spacing, typography, radii, and contrast ratios.

## Core Principles

1. **Typography carries the page.**
   - **DM Sans** (`next/font/google`, weights 400/500/600) is used for all UI and marketing copy.
   - Display headlines use medium weight (`500`), sentence case, balanced wrapping, and tight negative letter-spacing (`-0.025em` to `-0.01em`).
   - **JetBrains Mono** (`next/font/google`, weights 400/500) is reserved strictly for CLI commands, DNS records, API payloads, and technical codes.

2. **Pill buttons, large rounded surfaces, minimal borders.**
   - Primary buttons are solid dark pills (`#121317` on light, `#f4f6fb` on dark) with `rounded-full`.
   - Secondary buttons are soft neutral pills (`#f0f2f6` on light, `#1c202c` on dark) without heavy borders.
   - Marketing cards, pricing tiers, and product showcase frames use `24px` (`rounded-3xl`) corners and subtle hairline borders or soft elevation rather than dark glassmorphism or drop-shadow stacks.

3. **Restrained, accessible motion.**
   - Transitions use `cubic-bezier(0.16, 1, 0.3, 1)` at `200ms`–`350ms`.
   - No WebGL shaders (`LiquidChrome` removed), no grid overlays, no pinging status dots, and no per-word hover animations.
   - All motion honors `@media (prefers-reduced-motion: reduce)`.

4. **Marketing airiness vs. App density.**
   - **Public pages (Home, Pricing, Enterprise, Blog, Docs, Legal, Status):** Slim `56px` sticky header with mega-dropdown panels (`Product`, `Developers`, `Resources`), generous section rhythm (`56px`–`104px` vertical padding), and a clean multi-column footer with oversized SubDNS wordmark.
   - **Auth pages:** Centered single-column layout on the clean canvas with rounded inputs and pill CTAs.
   - **Dashboard, Developer, Admin:** Identical semantic tokens and UI primitives (`Button`, `Card`, `Input`, `Badge`, `Dialog`, `Tabs`, `Select`, `Switch`), tightened to compact headings (`20px`–`24px`), crisp `16px` (`rounded-2xl`) cards, readable data tables, and zero decorative gradients.

## Semantic Token Mapping (`globals.css`)

All components consume semantic Tailwind v4 tokens defined in `src/app/globals.css` (`--color-background`, `--color-surface`, `--color-surface-subtle`, `--color-foreground`, `--color-muted-foreground`, `--color-border`, `--color-primary`, `--color-secondary`, `--color-accent`, `--color-success`, `--color-warning`, `--color-danger`, `--color-info`) rather than hard-coded hex values in pages.
