---
name: apple-hig-interaction
description: "Apple Human Interface Guidelines-style interaction design for FoodAI: flows, navigation, touch targets, states and feedback on iPhone-first PWA screens. Use when designing or reviewing user flows and interactions."
---
# Apple HIG & interaction design

- iPhone-first, works on Android and desktop. Respect safe areas (`env(safe-area-inset-*)`) in standalone mode.
- Navigation: a clear hierarchy of Home (search + pantry + categories) → Results → Recipe. A visible back control in standalone mode (no browser chrome). A separate Console area.
- Touch targets ≥ 44×44 pt. Primary action reachable by thumb. One primary action per screen.
- Feedback for every action: immediate visual response, then a loading state, then a result. No dead ends: every empty, error or offline state offers a next step (retry, broaden, browse).
- Clarity over decoration: plain language ("You have 5 of 8 ingredients"), and "probably have" for fuzzy matches.
- Respect user settings: Dynamic Type-like scaling (rem units, no fixed heights), reduced motion, dark mode.
- Install help on iOS: a short, dismissible "Share → Add to Home Screen" sheet. Never nag.
- Console flows: chat → propose → review diff → confirm dialog → result, with a destructive-style confirm for Approve.
- Guidelines source: https://developer.apple.com/design/human-interface-guidelines/ (not re-read in the research pass; check specifics there).
