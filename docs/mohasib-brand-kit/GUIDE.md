# Mohasib brand & UI reference

Working edition · 5 November 2026. Existing values are extracted from the current checkout. Recommendations are explicitly marked. The visual guide is `index.html`.

## Brand foundation

**Company positioning:** Mohasib provides technology-enabled business services in Morocco under three propositions: Start your business, Run your business, and Scale your practice. Use the [project strategy](../STRATEGY.md) for brand messaging and service claims.

**Product messaging reference:** The November 2026 kit focuses on financial administration and the AI-assisted workspace. Its proposed line, “Your business finances, clear and connected,” applies to that experience.

**Existing French product language:** “Que souhaitez-vous faire aujourd’hui ?”, “Assistant Mohasib”, “Créer une facture”, “Vérifier les impayés”.

**Personality, proposed:** composed, precise, helpful, quietly capable. Warmth comes from gold and conversational language; trust comes from clear amounts, explicit statuses, sources, and predictable controls.

**Design principles:** lead with the next useful task; keep financial data easy to scan; keep decorative color sparse; let business context carry the hierarchy; show what an AI action will do and whether it needs validation.

## Identity

The current UI combines the existing geometric mark with “Mohasib” in Manrope Light 300, 24px, tracking -0.03em. The mark is 28px with a 4px gap. The website header uses the gold mark alone. The full component supports separate mark and wordmark colors.

Use the source mark from `public/favicon.png`, which is rendered as a CSS mask in `SidebarLogo.tsx`. The gold raster in `assets/favicon-gold.png` and the source PNG are copied, not redesigned. Existing wide lockups are supplied for reference; they do not exactly match the current live wordmark. PNGs are not editable vector masters.

**Proposed production rules:** minimum mark 24px; minimum full digital lockup at its current 28px mark/24px wordmark size; clear space at least half the mark width on every side. Use ink on light backgrounds, gold as an accent, and white on ink. Never stretch, rotate, add a glow, or typeset the wordmark in the UI body font. Reverse treatment is demonstrated using the source alpha mask, not a new exported master.

## Color roles

| Role | Existing value | Use |
| --- | --- | --- |
| Brand gold | #C8924A | Mark, illustration, selective emphasis; current auth action fill |
| Ink | #111621 | Shell, website text, dark actions |
| Navy | #0D1526 | Logo and deep brand ink |
| UI text | #1A1A2E | App headings and primary action labels |
| Secondary text | #374151 | Labels and wordmark |
| Muted text | #6B7280 | Explanatory copy |
| Canvas | #FFFFFF | Default website and app background |
| Chrome | #F4F3EE | Sidebar, top bar, neutral status badge |
| Action sand | #F4E9CD | Main app creation action |
| Warm inset | #F0EDE5 | Supporting grouped content |
| Divider | rgba(0,0,0,0.08) | Surface and row separation |
| Control border | rgba(0,0,0,0.14) | Inputs and stronger boundaries |
| Utility fill / border | #F1F2F3 / #D7DADF | Secondary actions |
| Copper, secondary legacy palette | #976224 | Older marketing tokens and illustrative shading |

**Proposed accessible companion colors:** dark copper #875C27 for gold-colored body links on white; navy text on gold-filled controls; navy focus outline for controls on light surfaces. These complement the existing brand palette and are not applied to the product by this kit.

Contrast in the visual guide is computed using WCAG relative luminance. Normal text target is 4.5:1, large text 3:1; essential control boundaries and focus indicators need 3:1 against adjacent colors. White on current gold fails even 3:1. Gold on white is decorative, not a safe body-text pairing. A thin neutral border may be sufficient for decorative grouping but does not by itself establish a form control boundary.

## Typography

| Role | Current / recommended value | Evidence |
| --- | --- | --- |
| Wordmark | Manrope 300, 24px, -0.03em | SidebarLogo |
| UI family | Plus Jakarta Sans, 400–700 | globals.css / layout |
| Public hero | 20–28px, 400, 1.4, -0.02em | Homepage and integrations |
| App page title | 18px, 500, tight line height | PageHeader |
| Card title | 12–14px, 500–600 | Dashboard / shared surfaces |
| Body | 12.5–14px, 400, 1.5–1.8 | Shared controls / public copy |
| Form label | 12.5px, 500 | .label |
| Table body | 12.5px, 400 | td |
| Helper / status | 11–12px | PageHeader / badge |
| Dashboard amount | 34px, 400; unit 22px | DashboardAmount source |
| Mobile form entry | 16px minimum | app media query |
| Editorial optional | Ledger | Defined font; not the current homepage title |

**Recommended:** use 14px for new prose and 12.5px only for dense desktop data. Keep low-contrast 11px text to nonessential metadata; increase essential helper copy to 12–14px and #6B7280 or darker. Use tabular numerals and right alignment for money. Present decimal precision consistently within a column. Do not add Suisse Intl to the system merely because unused font assets exist in the repository.

## Spacing, shape, motion

Existing root values: 40px standard controls; 32px compact controls; 42px minimum mobile controls; 24px card padding; 28px section rhythm. Mobile overrides use 18px card padding / 22px section spacing in the root system. Workspace content uses 16px horizontal padding on mobile and 22px on desktop, 20px top on mobile / 30px desktop.

The rendered system uses **several intentional shapes**: root structural default 0px; input radius 6px; button 8px; table wrapper 12px; floating sidebar/top bar 16px; assistant composer 18px; status badge 0px; suggestion chips fully rounded. Do not infer the final appearance solely from the root radius token. Component rules override it.

Use 4/8/12/16/24/28/32/48px as a proposed practical spacing scale. Prefer flat surfaces with thin dividers. Most app shadows resolve to none. The assistant composer explicitly restores a subtle shadow; the top-bar dropdown has an explicit raised exception.

Motion: existing transitions mostly 120–200ms; use 150ms ease for routine feedback. Honor reduced motion. Existing primary actions can translate upward 2px on hover. Proposed: keep dense financial-table actions stationary to avoid visual jitter.

## Component specifications

### Primary and utility actions

Current app primary creation action: pale sand #F4E9CD, label #1A1A2E, 8px radius, 1px subtle border, typically 36–40px high. Hover moves to white with a gold border. Secondary action: #F1F2F3, #D7DADF border, #4B5563 text; hover #E5E7EB. Disabled actions use opacity .55 and cannot be activated. Loading retains its label and width with a progress icon and disabled repeat submission.

Current auth actions use gold with white text. This is a contrast issue; the kit recommends ink on gold or white on dark copper. Use one visually dominant submit/create action per task area. Confirmation actions must name the action, e.g. “Envoyer la facture”.

### Forms

Visible label above control; 6px label-to-field gap; 40px control; 6px field radius; 12.5px desktop entry / 16px mobile. Error: explicit message adjacent to the field, red boundary, aria-invalid, and aria-describedby. Focus: proposed 2px navy ring with 2px offset; do not rely on a slight border shift. Mark optional fields explicitly. Use a persistent label rather than a placeholder as the only prompt.

### Tables

Reuse `.tbl`, `SortableTh`, `TableSelectionCheckbox`, `TableBulkActions`, and `DocumentStatusBadge`. Existing wrapper radius 12px. Headers use #F3F4F6, medium 11px type, with 10px/14px padding in the app; rows have a 37px minimum and 8px/14px padding. Amount columns align right. Current global table text may be uppercased; confirm the relevant component override before matching its exact casing.

Badges are neutral rectangular chips with a colored 5px dot and a text label. Existing dots: paid #4ADE80; sent #60A5FA; overdue #F87171; draft #9CA3AF; pending #FBBF24. Preserve the label so meaning never depends on the dot. Legacy `.b-paid`, `.b-pending`, and `.b-overdue` use tinted fills; use the document badge component when designing invoice tables.

### Navigation and page headers

Desktop sidebar 210px (collapsed 56px), positioned 12px from edges; main column offset 234px (collapsed 80px). Top bar 56px. Icon tile is 38px with 8px corners and chrome fill; page title 18px/500, subtitle 11px; title block and right actions stack on narrow screens. Reuse `PageHeader`, `AppShell`, `AppTopBar`, and `WorkspacePageSurface`.

Existing invoice status filters use a dark selected button in a neutral toolbar. Generic `.tabs` use an underline pattern. These have separate jobs: use neutral toolbar filters for subsets of one table, underline tabs for sections of a page. Do not turn every filter into a gold pill.

Mobile switches below the md breakpoint (768px) to a header plus a Menu dialog. The menu button is at least 44px high. Do not assume an older bottom-tab navigation pattern. Keep the table in a labeled horizontal scroll region or design a compact record list; avoid hiding the amount or status to make it fit. Proposed touch target for new screens: 44px, while existing root controls are 42px.

### System and AI states

Design default, hover, focus, selected, disabled, loading, empty, error, success, and permission-limited states. Distinguish empty results from no records, and a network failure from either. Keep draft input after a failed request. Loading feedback should announce progress without replacing the entire screen.

Assistant UI: white 18px composer, gold accent, attachment affordance, explicit send button, task suggestions. Show pending, processing, ready-for-review, completed, and failure states. Recommendation: financial edits display their target and impact before confirmation; never style “generated” as “validated” automatically. Use sample data only in mockups.

## Voice and localization

French is the current primary UI language. Use “vous”, direct verbs, concise explanations, and natural Moroccan business terminology. Product name is “Mohasib”; assistant is “Assistant Mohasib”. Use “Créer une facture”, “Enregistrer le paiement”, “Exporter”, “Réessayer”. Avoid vague “OK”, generic success text, and claims of guaranteed regulatory correctness.

Suggested examples:

- Empty: “Aucune facture pour le moment. Créez votre première facture.”
- Filter result: “Aucune facture ne correspond à ces filtres.”
- Error: “La facture n’a pas été envoyée. Vérifiez votre connexion et réessayez.”
- Success: “Paiement enregistré.”
- Review: “Vérifiez les informations extraites avant de les enregistrer.”

Use the existing fr-MA number format and MAD currency label; keep HT, TVA, and TTC distinct. Sample dates in the kit use day/month/year. Arabic typography, translated terminology, and RTL behavior are not established by the inspected screens; create and review a dedicated locale spec before designing that variant.

## Illustration and iconography

Existing illustration family: small document/accounting objects, warm cream paper, gold/copper shading, soft dimensional depth, clean light canvas. Reuse the supplied SVGs for illustrative moments. Do not use detailed illustrations as toolbar icons.

The existing navigation destination map uses filled Remix Icons (`react-icons/ri`); supporting controls use Lucide. Reuse `NAVIGATION_ICONS` for sidebar and page-header destinations. Keep utility icons approximately 16–18px with consistent stroke weight. Success feedback uses actual icon components rather than emoji.

## Decisions to make before broad UI work

1. **Gold contrast:** current white-on-gold controls and gold body links need an accessible companion treatment. Recommended: ink labels on gold, dark copper links, navy focus ring.
2. **Geometry:** older DESIGN_SYSTEM.md says 2px controls / square tables; rendered controls are 6–8px, tables 12px, floating chrome 16px. Recommended: preserve the current component-specific hierarchy and update the older document separately.
3. **Primary action:** `.btn-gold` can resolve differently through global selectors; use the semantic “primary creation” role rather than guessing by its class name.
4. **Website palette:** older `marketing-*` tokens describe a cream editorial site with gradients; the current homepage is white, compact, and assistant-led. Follow the current homepage for new website screens.
5. **Status family:** neutral document chips and older tinted badges coexist. Choose `DocumentStatusBadge` for documents; keep system alerts distinct.
6. **Typography:** Ledger and Suisse assets are not evidence that either is the main current UI font. Use Jakarta for UI and Manrope for the wordmark.
7. **Dark theme:** the inspected dark shell is navigation chrome, not an established full dark-mode palette. This kit does not define dark-mode screen tokens.

## New-screen handoff checklist

- Main job and primary action are clear.
- Uses the shared shell, header, destination icon, and spacing.
- Amounts align and use consistent MAD formatting and precision.
- Every input has a visible label and all required interaction states.
- Loading, empty, filtered-empty, error, and restricted states are designed.
- Text and essential controls meet contrast targets; keyboard focus is visible.
- Small screens retain amount, status, and key action; touch targets are adequate.
- Long client names, large values, and realistic French copy fit.
- AI output distinguishes draft, review, and confirmed results.
- Ready for design review with components and responsive behavior annotated.

## Evidence and limits

Read: `src/app/globals.css`, `tailwind.config.ts`, `src/app/layout.tsx`, `src/components/SidebarLogo.tsx`, `src/components/PageHeader.tsx`, `src/components/DocumentStatusBadge.tsx`, `src/components/AppShell.tsx`, `src/components/AppTopBar.tsx`, `src/components/MobileNavigation.tsx`, `src/components/WorkspacePageSurface.tsx`, `src/lib/navigation-icons.ts`, `src/app/HomePageClient.tsx`, `src/app/HomePageClient.module.css`, `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/dashboard/DashboardAssistantBox.module.css`, `src/app/a-propos/page.tsx`, and older `docs/DESIGN_SYSTEM.md`.

Rendered locally: homepage, login, and `/facturation/factures` guest workspace at 1440px. Browser-computed styles confirmed sidebar 16px radius, top bar 56px/16px, table 12px radius, page title 18px/500, and no table/chrome shadow. Authenticated flows were read from source, not exercised. Components and invoice records shown in the kit are illustrative specimens, not live financial data.
