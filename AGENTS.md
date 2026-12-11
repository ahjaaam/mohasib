<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Mohasib strategy

Read [the project strategy](docs/STRATEGY.md) before proposing or implementing work on every Mohasib task. It governs product, design, engineering, brand, and commercial decisions and supersedes earlier SaaS-only positioning. Apply it alongside the technical and design rules below.

Prioritize paid customer validation, service delivery, and recurring revenue. Reuse existing capabilities, preserve working features, and automate proven workflows progressively. Distinguish implemented software, verified service delivery, and proposed offers in any claims you make. If a requested or proposed decision conflicts with the strategy, explain the conflict and ask the user for clarification before proceeding with that decision.

<!-- ASTRYX:START -->
Astryx v0.7.11 · 174 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx template <Block>` for parts it lacks; `astryx component <Name>` to read props before using one.
Changing an existing page? Keep it: skip step 2 and add blocks/components inside its sections.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then Tailwind utilities backed by tokens. No raw hex/px.
- Palettes and custom colors go through the theme, never :root overrides. Run `astryx theme add <slug>` to import; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any style={{…}}, raw <div>/<span>, imported .css/@apply, or hardcoded/arbitrary value (bg-[#fff], p-[13px]) with the component or a token-backed utility.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
<!-- ASTRYX:END -->

## App buttons

Use the Achats “Importer depuis mes emails” treatment for primary actions and the outlined “Importer” treatment for secondary actions. Use Astryx Button variants `primary` and `secondary`, or the existing `workspace-action-filled` and `workspace-action-outlined` classes for native controls. Keep their shared palette in `src/themes/mohasib/mohasibTheme.ts`.

## Mohasib page design

Before creating or changing a page, read the closest existing page in the same part of the app and identify which layout and components to reuse. For new pages, choose and adapt the Astryx template to match that Mohasib reference. Keep the existing page structure when adding features to a page.

- Signed-in workspace pages use `src/app/(app)/layout.tsx` and its `AppShell`. Reuse its navigation and content area.
- Use Achats at `src/app/(app)/inbox/page.tsx` as the reference for page headers, toolbars, and dense document tables. For accounts with individual charts, see `src/app/(app)/comptes-bancaires/BankAccounts.tsx`.
- For workspace create and edit drawers, reuse `src/components/WorkspaceFormDrawer.tsx`. See `src/app/(app)/stocks/StockCatalogDrawer.tsx` for a form example.
- Before handing over a new page, compare it with its reference on desktop and mobile. Check the title hierarchy, spacing, action placement, and table or form layout. Name the reference in the handoff.

## Language for chats and the app

Use English for all chat replies, progress updates, and handoffs. Use French for user-facing copy inside the Mohasib app.

## French interface and product terminology

This covers navigation, headings, buttons, forms, placeholders, empty states, errors, and accessibility labels. Reuse the app’s French wording for an existing concept. Use the existing Moroccan formatting conventions for dates, amounts, and currency.

- Use **Clients** for the section and **client** for a single record.
- Use **Comptes bancaires** for the bank account management page, sidebar, and module menu. Use **compte bancaire** for a single record.
- Reuse the shared labels in `src/lib/workspace-labels.ts` for these section names and `src/lib/routes.ts` for existing route URLs. Translate visible labels independently of internal identifiers and URLs.
- Before handoff, check the rendered navigation and changed UI states for English placeholders and inconsistent terms.
