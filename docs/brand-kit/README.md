# Mohasib brand & UI kit

Version 1 · 5 November 2026 · working reference for design review.

Open `index.html` in a browser. It is a standalone visual guide with embedded artwork, copyable colors, component specimens, a searchable invoice example, and a locally saved screen checklist. Google Fonts needs an internet connection; system fallbacks work offline. The kit does not change application styles.

## Files

- `index.html`: browsable, printable brand and UI reference.
- `tokens.json`: typed design tokens suitable for translating into Figma variables.
- `tokens.css`: namespaced CSS variables; reference only, not installed in the app.
- `GUIDE.md`: decisions, usage, component specifications, source inventory, and design handoff.
- `assets/`: copies of existing marks and four existing illustrations. `favicon.png` is the source used by the live logo mask. `logo.png` and `logo2.png` are legacy raster lockups; inspect their backgrounds and wording before use. No new vector master or logo redesign is implied.

## How to use

1. Review the Foundation, Identity, Color, and Typography sections.
2. Use the Components and Screen recipe when designing a remaining page.
3. Create Figma collections for Color, Type, Dimension, and Motion from the token reference. Keep existing and proposed accessibility choices distinguishable.
4. Check the Decisions section before standardizing older screens.
5. Use the checklist for each new screen. Its saved progress belongs to this browser, not the team.

Evidence: current local website, login, public guest invoice workspace, and source files. An authenticated dashboard was not available in the browser; its values were read from source. Some older documentation differs from the current implementation. This is a design reference, not a claim that every screen already conforms.
