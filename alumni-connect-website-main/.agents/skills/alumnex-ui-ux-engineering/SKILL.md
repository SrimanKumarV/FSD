---
name: alumnex-ui-ux-engineering
description: >-
  Enterprise UI/UX and responsive React/Tailwind engineering guidelines for
  Alumnex Connect, aligned with its Tailwind v3 theme, Stitch design tokens,
  dark/light modes, Framer Motion, accessibility rules, and mobile safe areas.
  Use when designing, building, or polishing frontend pages and components.
---

# Alumnex UI/UX Engineering

Build clean, enterprise-grade interfaces consistent with Alumnex Connect's existing design system and `frontend/tailwind.config.js`.

## Verified Design System & Styling Stack

- **CSS Framework**: Tailwind CSS 3.3.2 (`darkMode: 'class'`) with `@tailwindcss/forms`, `@tailwindcss/typography`, `@tailwindcss/aspect-ratio`. Do not introduce `styled-components` or competing CSS frameworks.
- **Typography**: `Inter` (default sans), `Outfit` (Stitch display/headline/body tokens), `JetBrains Mono` (code/mono).
- **Color System**:
  - CSS-variable-driven `primary` palette (`rgb(var(--color-primary-*) / <alpha-value>)`).
  - Brand accents: deep navy/slate (`secondary-900: #0f172a`), royal blue (`stitch-primary: #004ac6`, `primary-container: #2563eb`), purple/magenta (`alumni-magenta: #c026d3`), student cyan (`#0ea5e9`), and metallic gold accents where consistent with achievements/leaderboards.
  - Stitch semantic surfaces (`surface`, `surface-container-*`, `on-surface`, `outline-variant`) and status colors (`stitch-success`, `stitch-warning`, `stitch-error`).
- **Icons & Motion**: `lucide-react` (preferred) / `react-icons`, `framer-motion` v10 for purposeful, subtle transitions.

## Engineering Rules

1. **Preserve functionality**: Never replace functional pages or routes in `frontend/src/pages/` with static placeholders or mock dashboards.
2. **Visual restraint**: Avoid cluttered layouts, excessive glassmorphism, or gratuitous gradients. Prefer crisp spacing, clear visual hierarchy, strong contrast, and consistent card elevation (`shadow-soft`, `shadow-medium`).
3. **Dark, Light & Studio Themes**: Support all 5 studio color themes plus light/dark parity (`ThemeContext.js`, `ThemeSystem.test.js`) and pair `dark:` utilities for every surface, border, text color, and interactive state.
   - Use `ConfirmContext.js` (field-anchored confirmations) and themed toasts (`react-hot-toast`) instead of browser `alert()`/`confirm()`.
4. **Responsive & Mobile-First**: Design cleanly from 390px (Playwright Mobile Chrome / Capacitor Android) through 1280px+ desktop. Prevent horizontal overflow and text clipping; use horizontal scroll containers for heatmaps/wide tables.
5. **Accessibility (`jsx-a11y`)**: Respect the ESLint `jsx-a11y` rules in `frontend/package.json`—semantic elements, keyboard handlers for clickable non-buttons, associated labels, meaningful `alt` text, and focus-visible rings.
6. **UI Hygiene**: Use `ErrorBoundary.js`, `UserAvatar.js`, `react-hot-toast` for feedback, and `userSafeError.js` for user-facing error messages. Never expose raw backend stack traces.
