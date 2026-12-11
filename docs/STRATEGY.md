# Mohasib strategy

Mohasib is a technology-enabled business services company focused on Morocco. We help customers start a business, run it, or scale an accounting practice. Proprietary software, AI, and automation give us an advantage in delivering those outcomes alongside human expertise and strategic partners. Software subscriptions can complement service revenue.

This document governs product, design, engineering, branding, and commercial decisions. It supersedes earlier documentation that treated accounting software subscriptions as the entire business. The propositions below define the strategy. Verify delivery scope and availability before making customer-facing claims.

## One brand and three commercial propositions

| Proposition | Customer and outcome | Service scope | Revenue model |
| --- | --- | --- | --- |
| **Start your business** | Future entrepreneurs. Make starting a business in Morocco simpler. Doola is a positioning reference. | Company formation, business domiciliation, administrative formalities, launch assistance, and ongoing administrative support. | One-time service fees and recurring subscriptions. |
| **Run your business** | Small and medium businesses. Run day-to-day finances with support from a modern digital fiduciary. | Accounting and bookkeeping, tax compliance, payroll management, invoicing and expense management, financial reporting, document management, and AI-powered financial assistance. | Monthly service packages, optional software subscriptions, and additional professional services. |
| **Scale your practice** | Accounting firms. Reduce production costs, increase capacity, and improve profitability with an AI and technology partner. Firms can retain their existing accounting software. | Accounting production outsourcing, invoice processing and data entry, document digitization, workflow automation, AI implementation, bank reconciliation, custom technology solutions, and dedicated production capacity. | Implementation fees, volume-based pricing, project fees, and recurring service contracts. |

Lead with the outcome the customer wants. The brand should convey simplicity, reliability, modernity, professional expertise, and technological excellence. Keep the product experience clean and focused on the customer’s work.

## Service delivery and the platform

Use a common platform for customer-facing and internal work. Give each role the access and tools needed for its part of the service.

- Future entrepreneurs use it to access formation and domiciliation services.
- Business owners manage finances, work with their accountants, and access professional services. The existing business workspace is the foundation for this experience.
- Accounting firms request services, monitor progress, and receive completed work.
- Internal operators process work, manage operations, and check quality.
- External providers and strategic partners deliver specialized or regulated work with appropriate access.

Favor shared infrastructure with role-specific permissions, workflows, and interfaces. Create a separate application only when the delivery need warrants it. Mohasib can coordinate internal operators, qualified accounting professionals, and external providers while giving customers a consistent experience. Confirm delivery ownership and applicable professional, legal, and regulatory requirements before offering regulated work.

## Competitive strategy and commercial priorities

Compete through exceptional user experience, native AI, automation, simpler workflows, human-assisted delivery, and Moroccan market expertise. Make the service easy to understand and use, and measure the outcomes it delivers. Integrate with established accounting systems where useful. Treat Sage, Odoo, and QuickBooks as potential systems customers may continue using. Feature parity with accounting and ERP suites is outside the strategy.

Commercial validation is the immediate priority after several months of development and strategic changes. Use existing capabilities to generate revenue quickly, establish clear positioning, validate demand through paid engagements, and build recurring revenue. Keep new development proportionate to the evidence. Use manual or human-assisted delivery when testing an offer, and automate proven workflows progressively to improve efficiency and margins. A paid engagement can begin with a defined scope and delivery process before a dedicated software module exists.

## Decision criteria

Before proposing development, ask:

- Will it help acquire paying customers?
- Will it improve service delivery?
- Will it reduce operating costs?
- Will it improve customer satisfaction or retention?
- Will it contribute to revenue or profitability?
- Can existing capabilities achieve the outcome?
- Is the need immediate, or can it wait for paid demand to be validated?

Preserve working functionality. Avoid feature bloat, premature scaling, and complexity that lacks a delivery or commercial need. In plans and customer copy, distinguish software evidenced in the repository, services whose delivery and availability have been confirmed, and future offers or capabilities. If a proposed decision conflicts with this strategy, flag the conflict and ask for clarification before proceeding.

## Repository baseline and alignment gaps

Source review dated 9 December 2026. The evidence below establishes what exists in the checkout. Production availability, paid demand, and the ability to fulfill a professional service still require separate evidence. The [November repository audit](../MOHASIB_AUDIT.md) records engineering findings from its own snapshot.

| Area | Existing in the repository | Gap against the strategy |
| --- | --- | --- |
| Entrepreneur intake | The [homepage](../src/app/HomePageClient.tsx) presents business creation and links to WhatsApp through the footer. | The documented path ends at contact. It does not establish a dedicated intake form, in-platform ordering, progress tracking, partner fulfillment, or delivery of administrative support. |
| SME finance and assisted service | The [business workspace](../src/app/%28app%29/layout.tsx) supports invoicing, purchases and document capture, banking and transaction review, reporting, and an AI assistant. The [payroll workspace](../src/app/%28app%29/paie/page.tsx) includes preparation and payslip workflows. | These tools can support bookkeeping, tax, payroll, and reporting services. The code does not establish a managed package, professional review and filing, or an end-to-end customer-to-operator service workflow. |
| Accounting firm workspace | [Comptable Pro](../src/app/comptable-pro/layout.tsx) supports role-scoped client dossiers. Dossier workflows cover purchases, transactions, entries, and [spreadsheet exports](../src/app/comptable-pro/dossiers/%5Bid%5D/export/ExportClient.tsx). | Dossiers support a firm's own work. The reviewed paths do not establish a way for firms to order outsourced work, track delivery, or receive completed deliverables. File exports support handoff. Confirm compatibility with each target accounting system before promising an integration. |
| Shared platform and operations | Business and cabinet layouts reuse `AppShell`, Supabase authentication, and scope checks. The [admin workspace](../src/app/admin/layout.tsx) has a separate protected interface for leads, onboarding, subscriptions, and support. | Multiple role-specific layouts already coexist in one app. The admin flows support account operations. They do not establish cross-role service assignment, quality review, or scoped partner handoffs. |
| Public positioning and pricing | The [homepage](../src/app/page.tsx) presents business creation, accounting, and technology services. The [onboarding flow](signup-onboarding.md) is organized around software plans. | The public entry points do not yet communicate all three propositions as a unified service business. Software entitlements and subscriptions do not define scope or pricing for managed services, outsourced production, or one-time engagements. |
