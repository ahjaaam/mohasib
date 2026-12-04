# Mohasib numbers audit

**Snapshot:** 20 November 2026, local working tree over d9fa690. This includes local source changes. **Method:** read-only source and migration review, local test run and deterministic arithmetic examples. No customer data or external services were used. Live database grants, production migration parity, provider extractions, and rendered values for real records are **UNVERIFIED**. The repository-wide release context is in MOHASIB_AUDIT.md §§7 and 11.

## Verdict

**Mohasib cannot currently warrant identical, traceable numbers across its financial surfaces.** The strongest shared path is client receivables, which derives balances from confirmed payment IDs and linked posted credits. Three especially consequential failures are dossier documents exported as if they were ledger data, over-collection allowed on some payment paths after an avoir, and period locking enforced unevenly. The explanations below distinguish arithmetic defects from valid differences in basis such as cash received versus invoiced sales. References: src/lib/customer-receivables.ts, src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx, supabase/migrations/106_atomic_invoice_payments.sql, 134_chat_invoice_payments.sql and src/lib/period-check.ts.

## 1. Metric registry

**Notation.** R2(x) = Math.round(Number(x) × 100) ÷ 100 unless a row specifies SQL round, formatting only, or another operation. C(x) = the integer before division by 100. TS arithmetic uses binary64 Number even where centimes are accumulated. Sum and count operate on the rows admitted by the stated filter. A calendar interval includes both date endpoints unless explicitly marked half-open. Code paths below are rooted at the repository. Repeated metric families have one row for the shared formula and additional rows for competing definitions. Money copied from a record is identified as stored, even where display formatting rounds it. Fixed presentation numbers, identifiers and literal labels such as the table page size are outside the monetary/count registry. Source-level release and usage counts are included separately.

### Dashboard, Analyse, Ventes and settlement

| Figure and screen | Exact basis and source | Computation and evidence |
|---|---|---|
| Business TB · Chiffre d’affaires, period headline and day/month bars | Sum C(invoices.subtotal) ÷ 100, bucket by issue_date or its month. Owner business only, facture or null invoice_type, status except draft/cancelled, dates through Casablanca today. Gross stored HT, currency unfiltered, no credit netting. Four periods start Jan 1, current month, current quarter or five month starts back. | Server, src/app/(app)/dashboard/page.tsx · getDashboardPeriods, getInvoicedAmounts, buildRevenueViews. |
| Business TB · spending categories | Business transactions, expenses in chosen TB range through today, magnitude ≥0.01, no recognized internal transfer, MAD preferred else first currency. Sum C(abs(amount)) ÷100 per normalized category, top six. Bar width = amount ÷ largest category ×100. | Server, src/app/(app)/dashboard/page.tsx · SpendingBreakdown, getPeriodTransactions and src/lib/transaction-insights.ts · buildTransactionInsights. |
| TB · client/supplier balances and schedule | Group positive rounded restant by currency. Sum and count per group, sum in overdue (<today), this week (<next Monday), following two weeks, later, separately undated. Draft/review/approval count is row count and amount sum of positive valid cents. Customer amounts use canonical receivables below. Supplier loader uses receipt purchase area, matched/pending, invoice-like OCR and supplierDocumentBalance. Draft queue sources invoice totals. | Server, src/lib/{dashboard-invoice-balances,dashboard-invoice-balances.server}.ts · summarizeInvoiceBalances, loadDashboardInvoiceEvidence, src/lib/supplier-profiles.ts · supplierDocumentBalance. |
| TB · overdue and due-soon client drawer, task counts | Overdue = customer receivables overdue count/sum. Due soon = remaining-positive with due_date in [today,today+7], count and sum C(remaining). Suggested counts include overdue client invoices, summed supplier overdue/review/approval counts and first reconciliation view's sum of toReview by currency. | Server, src/app/(app)/dashboard/page.tsx · OutstandingInvoices, DashboardPage. |
| Dossier TB · billed HT, charges, net, counts and chart | Dossier-scoped invoices by issue_date, transactions by date in selected global period when set. HT = Σ Number(subtotal) for non-draft/non-cancelled rows in component input, with no invoice-type/currency check at load. Charges = Σ abs(expense amount), net = Σ (income amount, otherwise −abs(amount)), counts = loaded transactions, expense rows and unpaid receivables. Chart groups transaction debits/credits by day or month via buildFinanceChartData. Client current debt is separate and ignores global period. Tables echo stored totals. | Server route with client presentation, src/app/comptable-pro/dossiers/[id]/dashboard/{page,DossierDashboard}.tsx · DashboardPage, DossierDashboard, src/lib/finance-chart.ts · buildFinanceChartData. |
| Analyse · movement count, entries, exits, net, transfer count | Selected month/year by date-string slices and one selected transaction currency (null/empty defaults MAD). Count all in currency, skip nonfinite for arithmetic. All finite non-transfer income / expense → respective Σ C(abs(amount)), net = incoming−outgoing. Recognized transfer increments its own count and contributes zero to flow. | Browser, src/app/(app)/analyse/InsightsPage.tsx · InsightsPage, src/lib/transaction-insights.ts · buildTransactionInsights. Dossier uses same component. |
| Analyse · categorized and match counts, category amount and % | For finite rows compare confirmed allocation sum by transaction_id (invoice_payments.montant) to amount−0.01. Classification order: fully matched, allowed no-invoice review with flag, partial if allocation >0, unmatched otherwise. Independently count uncategorized row and transfers. Expense class amounts = Σ cents after transfer removal and category normalization. Share = Math.round(category cents ÷ outgoing cents ×100), 0 if denominator 0. | Browser, InsightsPage and buildTransactionInsights, helpers in src/lib/bank-workspace.ts. |
| Ventes · draft, recurring to issue, quote draft/sent/accepted/expired | Load all quotes and invoice drafts (facture or null), recurring iff recurring_source_invoice_id. Quote status defaults from devis_status, and sent with expiry < Casablanca today becomes expired. Per bucket count and Σ C(total) by uppercased currency. No period filter. | Server, src/app/(app)/ventes/page.tsx · loadDocuments, metric, SalesOverviewPage. |
| Ventes · current collections, due this/next week, due chart, top customers, received | Due/overdue counts and amounts from canonical receivables. Week starts Monday. Current week includes today to next Monday exclusive, next through following Monday exclusive. Due chart sums positive remains by due month (five-month window, older/later/undated buckets), labelled due or overdue. Top six customer IDs by remaining, displays overdue subtotal. Received = all confirmed receipts through as_of on eligible issued invoices with a positive received amount, including partially paid ones. | Server, src/app/(app)/ventes/page.tsx · summarizeBalances, metric, src/app/(app)/ventes/SalesOverview.tsx. |
| Canonical client invoice and workspace balances · Recouvrement, client page, TB, Ventes, invoice detail, assistant | Eligible owner/dossier invoices and avoirs, status in sent/paid/overdue/partiellement_payee, issue ≤ Casablanca today. Query requires explicit facture/avoir_client though calculator can accept null as facture. Paid = Σ positive cents from unique confirmed encaissement allocations for eligible invoice dated ≤today, last date max, payment count distinct evidence. Credits = unique eligible same-client avoirs linked to eligible invoice, other credits tracked separately. Remaining = max(0,TTC−cash−credit), overdue if >0 and due<today. Workspace sums positive amounts, counts positive eligible rows and all eligible invoices. Mixed currency fails, not summed. | Server, src/lib/customer-receivables.server.ts · getCustomerReceivables, src/lib/customer-receivables.ts · calculateCustomerReceivables, receivablesToday. Rows used by src/app/(app)/suivi-paiements/SuiviClient.tsx, src/app/api/customer-receivables/route.ts and invoice pages. |
| Recouvrement · table counts, age, days, paid progress, reminders | Filtering counts the resulting rows by tab/search/dates. Aging groups by displayed client name, discards remaining ≤0.01, sums current/undated, 1–30, 31–60, 61–90, >90 days and total. Day difference = UTC midnight difference around Casablanca calendar today. Progress clamps paid/total×100 to 0–100 and rounds accessible label to whole %. Reminder count = invoices.relance_count (defaults 0) and last date stored. | Browser, SuiviClient.tsx · ClientsSection, AgingTable, daysFromNow, PaymentProgress, RelanceModal. |
| À payer · supplier TTC, paid, remaining, overdue counts and aging | receipts.status=matched in current owner/dossier, supplier invoice and no avoir filter. TTC = abs(ocr_data.amount), paid = OCR JSON montant_paye, paid if explicit status or amount coverage within 0.01, unpaid sum = Σ max(TTC−paid,0). Overdue if due<today among unpaid. Browser filtering, progress and aging share above cutoffs. No join to supplier credit notes for these amounts. | Browser, SuiviClient.tsx · supplierTotal, supplierPaid, isSupplierPaid, SuppliersSection, AgingTable, main component, src/app/(app)/a-payer/page.tsx and cabinet wrapper. |
| Supplier profile and purchased document count/TTC | Group non-ignored supplier receipts by normalized OCR name or matching ICE, sum absolute amount_ttc fallback legacy amount, count receipts and use max document date. Profile/queue balance uses absolute rounded amount_ttc before legacy amount, requires matched and no avoir, explicit paid →0, else R2(total−paid) clamped. Current date affects overdue only. | Browser/server depending caller, src/lib/supplier-profiles.ts · supplierSummaries, supplierDocumentBalance, src/app/(app)/inbox/page.tsx · SuppliersView. |
| Dashboard deadlines, calendar and reminders | Countdown = local calendar difference for each configured or default date, no accounting calculation. Aggregated deadlines use stored event/task dates and eligible client/receipt deadlines. Counts are displayed cards/rows or due groups. | Server and UI, src/lib/dashboard-deadlines.ts · differenceInCalendarDays, getDefaultDashboardDeadlines, mergeDashboardDeadlines, src/app/(app)/calendrier/page.tsx · CalendarPage, src/app/(app)/dashboard/DashboardTasks.tsx. |

### Treasury, statements, movements and journals

| Figure and screen | Exact basis and source | Computation and evidence |
|---|---|---|
| Comptes bancaires / Trésorerie · registered vs statement closing | Per active bank account use current_balance/balance_as_of in treasury_accounts when known and eligible, with legacy bank_statements closing_balance/period_end and archive company_documents.treasury_statement metadata fallback/display. Deduplication selects latest applicable date, then update/create timestamp per identity. No live balance sum from transaction rows. | Server src/app/(app)/tresorerie/data.server.ts · loadBankBalances, loadTreasuryAccounts and src/app/api/bank/accounts/route.ts. DB trigger record_treasury_statement from 147 revised in 151. |
| Comptes bancaires · statement history and 30-day activity | Stored closing and per-row statement_balance_after when available. Through Casablanca today, 30-day zero-filled calendar, keyed transactions by statement_account_key, accumulate C(abs(amount)) into income/expense buckets. | Server src/app/(app)/tresorerie/data.server.ts · loadRecentBankMovements, display src/app/(app)/comptes-bancaires/BankAccounts.tsx. |
| Trésorerie / flux bancaires · monthly inflow, outflow, net, expense categories | Business transactions through Casablanca today, income/expense C(abs(amount)), valid and nonzero, recognized internal transfers excluded, grouped by currency and date month. Category totals sum expenses. UI totals chart points, difference = incoming−outgoing, filters determine shown months. | Server src/app/(app)/tresorerie/flux-bancaires/page.tsx · RecordedCashFlowsPage, browser CashFlowOverview.tsx. |
| Trésorerie / prévision · opening, daily forecast, incoming/outgoing, ending and shortfalls | Selected same-currency bank accounts. Opening = Σ C(current_balance) only if all balance_as_of ≤ start, else unknown. Scheduled unremoved treasury_expected_movements in date interval and selected accounts group by expected_on and direction. Running balance = opening + cumulative incoming−outgoing. Daily rows start, movement days, end, later chart presentation uses range net, minimum/negative balances from forecast rows. No actual movement roll-forward between snapshot and forecast start. | Browser src/app/(app)/tresorerie/TreasuryPlanning.tsx, helpers src/lib/cash-forecast.ts · buildCashForecast, addForecastDays. Server loads in prevision/page.tsx and data.server.ts. |
| Transactions · list count, amounts, balances, allocation links | List count is rows filtered by account, currency, month/year, direction and other local controls. Row amount uses stored transactions.amount, displayed with type, per-row running balance is stored statement_balance_after when present. Confirmed allocation count and linked invoice/document counts by transaction_id, Σ Number(invoice_payments.montant), plus matching receipt/journal source evidence. | Browser src/app/(app)/transactions/page.tsx · TransactionsPage and its load/filter helpers, src/app/(app)/transactions/AllocateTransactionModal.tsx. |
| Rapprochement · imported, booked, difference, counts and closing | Imports combine legacy bank_statement_lines signed amounts and bank_import business transactions signed by type, suppress tracked overlap. Ledger only configured bank account, bank source or explicit validated then check validated or source workflow posted. Signed validated = C(debit)−C(credit), compare by source/reference identity in month and currency. Sum each side, difference imported−validated, import count = rows with imported value, toReview = nonmatched incl missing, different, ambiguous, ledger-only. Latest archived printed closing per account is shown independently. | Server src/lib/bank-reconciliation.server.ts · loadBankReconciliationData, loadBankReconciliation, loadBankReconciliationPeriods, src/lib/bank-reconciliation.ts · reconcileBankMonth, summarizeBankReconciliationPeriods. TB uses same helper per month then sums periods. |
| Bank import · normalized amount and preview counts, income, expenses | AI paths: debit-only −debit, credit-only credit, both credit−debit, else signed raw amount, zero dropped. Spreadsheet uses its parsed sign/columns. Browser marks candidates via local existing account/currency/day/signed amount key, preserves candidate ordinal to show similar rows as applicable, selected totals divide income and expense by sign, sum magnitude, plus checked/duplicate/skipped counts. Stored transactions use abs(amount) with type, sign retained in statement movement interpretation. | Server src/app/api/import/bank-statement/route.ts · normalizeTxs, parser and POST, browser src/app/(app)/transactions/BankImportModal.tsx · BankImportModal, map/apply candidates, doImport. |
| Écritures · row debit/credit, footer, monthly list | Business reads ecritures_comptables by company/date/journal, for each journal with no rows, derives VT from all invoices in window (TTC debit, HT or TTC credit, TVA credit, discount debit), and AC/BQ from posted transactions (journal by receipt presence, cash/expense/revenue account by direction). Dossier equivalent prefers legacy dossier_ecritures. Rows filtered by search before footer Σ debit and Σ credit. | Server query/derivation in src/app/(app)/ecritures/page.tsx · EcrituresPage, dossier ecritures/page.tsx · DossierEcrituresPage, browser src/components/EcrituresTable.tsx. |
| Écritures automatiques · row and footer, saved only | Paged ecritures_comptables for company null dossier, source_type neq manual, optional month and journal, then text search. Display stored debit and credit, Σ each over selected rows. | Server src/app/(app)/ecritures/automatiques/page.tsx · AutomaticEntriesPage, browser EcrituresTable. |
| Journal audit · event metadata/number fields | Audit event attributes, entity identifiers, and any shown historic payload values are stored evidence. Rows bounded by the query, no aggregate debit/credit or ledger rollup. | Server src/app/(app)/journal-audit/page.tsx · AuditLogPage, audit_logs, src/lib/audit.ts. |

### Documents, invoicing, purchases, PDFs and exports

| Figure and screen | Exact basis and source | Computation and evidence |
|---|---|---|
| New/edit invoice · line HT/TVA, subtotal, discount, net HT, TTC and weighted rate | Line HT = qty×unit price, line tax = HT×rate/100, sum raw line floats. computeInvoiceDiscount clamps discount to gross HT, R2 of discount, scales gross tax by post-discount/gross ratio, R2 tax and final net HT/TTC. Weighted header rate R2(100 × gross tax/gross HT) with default 20 if no HT. Persists gross subtotal, net tax/total, discount metadata, JSON items, MAD. | Browser src/app/(app)/invoices/{new/NewInvoiceForm.tsx,[id]/edit/EditInvoiceForm.tsx}, src/lib/invoice-discounts.ts · computeInvoiceDiscount. Dossier reuses invoice form. |
| Quotes and manual client avoirs · line totals, tax and document totals | Browser sums unrounded qty×unit-price HT and (qty×unit price×rate÷100) TVA, then TTC=HT+TVA, stored at database scale in invoices by invoice_type. No form discount calculation here. Quote acceptance/state/count and public view read stored values. Client avoir amount is a positive document magnitude, booking reverses direction. | src/app/(app)/devis/nouveau/NewDevisForm.tsx · NewDevisForm, src/app/(app)/invoices/avoir/new/NewAvoirForm.tsx · NewAvoirForm, src/app/devis/[id]/page.tsx and src/lib/accounting-engine.ts · bookAvoirClient. Form differences detailed in §3. |
| Sales lists/details · amounts, tax and tabs | Tables echo stored invoices.subtotal/tax_amount/total/items with filters by invoice_type, tab/status/date. Tab badges count corresponding filtered documents. Client invoice detail uses verified remaining/credit/received where available, list controls also consult legacy balance fields and computed today. Credit note rows carry type identity but usually display positive amounts. | src/app/(app)/invoices/{page.tsx,[id]/page.tsx,[id]/InvoiceActions.tsx} · InvoicesPage, InvoiceDetailPage, PartialPaymentModal, dossier detail in src/app/comptable-pro/dossiers/[id]/invoices/[invoiceId]/page.tsx. |
| Bulk sales invoice import · read/preflight counts and persisted amounts | Imported source amounts/tax/quantity stored as supplied or filled from parsed missing fields, imported rows accepted/rejected/error counts from preparation/result length. Currency accepts normalized three-character input. | src/lib/client-invoice-import.ts and src/app/api/invoices/import/route.ts · POST, src/app/(app)/invoices/BulkInvoiceImportModal.tsx. |
| Achats / notes de frais · OCR preview, chosen amount, confidence, counts, filtered totals | Pending/matched/ignored and selected rows count from receipts visible in each queue. Preview reads OCR signed amount/positive TTC, HT, tax or inferred amounts and separate discounts. HT mode calculates via computePurchaseAmountsFromHt, TTC mode uses supplied amount and computePurchaseAmounts, with editable preview fields. Processed-view footer sums its row HT/TVA/discount/TTC. Confidence is numeric mapping from model confidence, not accuracy. | Browser src/app/(app)/inbox/page.tsx · computeAmounts, computeReviewAmounts, LedgerView, ReceiptCard, src/app/(app)/receipts/page.tsx, src/lib/purchase-booking.ts and src/lib/ocr-engine.ts · normalizeMainResponse. |
| Supplier avoir · HT, TVA and TTC | User/receipt data chooses amount and rate, form derives/adds VAT and TTC, persists montant_ht, tva_rate, tva_amount, total in avoirs_fournisseurs. Adjustment type affects accounting counterpart. | Browser src/app/(app)/transactions/avoirs-fournisseurs/new/NewAvoirFournisseurForm.tsx, src/lib/accounting-engine.ts · bookSupplierCreditNote, supplierCreditNoteCounterpartAccount. |
| Sales invoice/quote/avoir PDF · lines, net base, discount, VAT breakdown, total | Reads stored quantity, rate, price, line amount, gross HT, discount, tax and TTC. Net base uses subtotal−discount. invoiceVatBreakdown proportionally allocates net base by raw line weight, buckets 7/10/14/20 and zero treatment, then reconciles rounded bucket totals to saved HT/VAT by adjusting largest bucket. Formatter prints MAD. Public and authenticated PDF populate different input fields. Page numbering is formatting. | Server src/lib/pdf/generateInvoicePDF.ts · generateInvoicePDF/fmtAmt, src/lib/tva-invoice-aggregation.ts · aggregateInvoiceVat, invoiceVatBreakdown, roundBreakdownToTotal, src/app/api/invoices/[id]/pdf/route.ts and src/app/f/[shortId]/route.ts. |
| Business ZIP · sales journal XLSX/PDF, purchases XLSX, grand livre, balance | Booked ecritures_comptables with date in range and (is_validated=true or source_type≠manual), null dossier, visible through RLS, no company_id equality in export query itself. VT/AC subsets. Sales spreadsheet sums each month and grand totals, PDF Σ per side. Purchases Σ per side, ledger groups by account with subtotals, balance sums debit and credit by account and shows positive side of D−C or C−D. Movement-only, no openings. Queries unpaged. | Browser src/app/(app)/export/page.tsx · generatePackage, entryAmount. |
| Business ZIP · Synthèse financière | Σ (credit−debit) on 7 accounts, Σ (debit−credit) on 6, difference displayed as net HT. Category breakdown same class-6 net but its column says TTC. Number of booked invoices/purchases = distinct nonempty source_id in VT/AC respectively, irrespective of specific source_type. | Browser src/app/(app)/export/page.tsx · generatePackage. |
| Dossier ZIP · sales journal, purchases journal and summary | Sales lines = all invoice rows except draft/cancelled by issue_date, including quote/avoir, HT=total−tax_amount, TVA=tax_amount, TTC=total, no signed reversal. Purchases = all expense transactions by date, TTC=amount, VAT via expenseTax = finite explicit nonnegative tax_amount else TTC×rate÷(100+rate) if rate>0, with missing rate default 20, HT=TTC−VAT. Summary Σ invoice TTC, Σ expense amount, difference, loaded invoice/expense counts. Queries unpaged. | Browser src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx · generatePackage, expenseTax. |
| Dossier ZIP · grand livre, balance, VAT PDF | Grand livre uses legacy dossier_ecritures debit/credit, balance groups by account and returns Σ D, Σ C and signed D−C. VAT collected = Σ tax_amount on all admitted invoice rows, estimated deductible = Σ expenseTax, net due = collected−deductible. No deduction evidence/tax point in that PDF. | Browser same ExportClient.tsx · generatePackage. |
| Business/dossier ZIP · Délais de paiement workbook | Per invoice in issue-date window (supplier OCR date or upload day), emit one row per recorded dated payment or one row without payment. Client priority = allocation history else legacy JSON, paid summary prefers montant_recu over sum, supplier total=abs(OCR amount), paid summary prefers OCR montant_paye. “Confirmed” helper drops suggested/rejected only, accepts missing status and has no payment type/date-cutoff filter. Balance = max(TTC−paid,0) repeated per row, delay = max(0,payment day−due day) and compliance based on each payment, not full settlement. | Browser src/lib/payment-deadlines-export.ts · confirmedPayments, rowsForInvoice, buildClientPaymentDeadlineRows, buildSupplierPaymentDeadlineRows. Business admitted client population is narrower than dossier. |
| Other exports/files/counts | Assistant CSV and XLSX and admin exports below. Archive/document ZIP has selection/file counts and PDF/XLSX document payloads, no extra monetary summation. Dialog table details and invoice attachments show original or generated values. | src/app/(app)/export/page.tsx · generatePackage, src/app/(app)/archive/page.tsx and provider generation endpoints. |

### Assistant, ancillary figures and administrative numbers

| Figure | Exact basis and source | Computation and evidence |
|---|---|---|
| Assistant · period cash, paid, VAT, deltas, supporting counts | Transactions in range by transaction.date through min(requested end, Casablanca today). Entries Σ C(amount) for income, exits Σ abs(C(amount)) for expense, includes recognized internal transfers. Net=entries−exits. Payments Σ C(invoice_payments.montant) confirmed encaissement, joined to issued facture with issue_date ≤ end, based on payment date. VAT Σ C(tax_amount) issued facture − finalized avoir, by issue date. Requires MAD. Counts=loaded rows/confirmed payments/selected document types. Delta=current−previous, % divided by previous if positive else absent. Explicit linked-authoritative difference / linked / no-link / out-of-period-linked payment subsets using transaction_id. | Server src/lib/{financial-summary,financial-period.server}.ts · calculateFinancialTotals, compareFinancialTotals, reconcileFinancialSources, loadFinancialPeriod, financialRecordPage, src/app/api/chat/route.ts. |
| Assistant · current receivables, payment preview, reminders, invoice tool | Reuses current evidence-based receivables for balance, reminders sum remaining cents on selected overdue rows. Payment preview remaining-after R2(remaining−amount), rechecked transactionally in 134. Invoice tool derives HT from TTC/(1+r) or input HT and rounds saved subtotal, tax and total individually. Correction preview compares original and recalculated centimes, protected variants checked. Invoice search reports count on page, not global. | Server src/lib/{chat-workflows.server,chat-agent,invoice-correction,invoice-search.server}.ts · prepareWorkflow, calculateAgentInvoiceAmounts, searchInvoices, SQL 134 and 135. |
| Assistant · record export | Transactions amount R2 sourced with original currency, date filter. Ledger journals/ledger/balance use paged ecritures_comptables, explicit company/dossier, validated OR non-manual, journals VT/AC. Per-account balance = Σ R2(debit)−Σ R2(credit) within interval, no openings. Record count = returned dataset length. Archive inventory uses created_at timestamp in Casablanca date window and metadata only. CSV/XLSX serialize same row arrays. | Server src/lib/chat-business.server.ts · numericAmount, allRows, loadBusinessExport, prepareBusinessExport, src/app/api/chat/business-export/route.ts. |
| Assistant · narration and evidence limits | Deterministic totals/value links above are provided to the model. Final text streamed from provider has no post-generation numerical validation. Tool limit/pagination can produce incomplete selections, the prompt instructs the model to disclose them. | src/app/api/chat/route.ts · SYSTEM_PROMPT, executeToolImplementation, POST, src/lib/financial-period.server.ts · financialRecordPage. Actual model answer accuracy **UNVERIFIED**. |
| Stocks · quantity, deltas, thresholds, counts and page ranges | Stored stock_items.quantity and low_stock_threshold, plus latest movement delta/quantity_after. SQL record_stock_movement adds/subtracts quantity or sets counted quantity through delta, records before/expected metadata. Inventory sums positive item differences as applicable and displays stock counts/filtered rows. Catalog sale prices come from invoice_items_catalog, not stock valuation. | SQL migrations 144,145, UI src/app/(app)/stocks/{page.tsx,StockArticles.tsx,mouvements/page.tsx}, src/lib/stocks.ts · parseQuantity. |
| Manza and YouCan · amounts, order/payment counts | Manza link amount uses verified invoice remaining in src/lib/manza.server.ts · createManzaInvoiceLink and provider accepted/settled states, recording follows confirmation. YouCan displays stored order amounts and currency, SQL counts imported orders, cancels, paid/fulfilled subsets and grouped sums from youcan_orders, order line count = full items.length before output limit. | src/lib/{manza.server,youcan.server,youcan}.ts and supabase/migrations/{139_youcan_integration,140_manza_integration}.sql. Provider settlements/returns **UNVERIFIED**. |
| Plans, price, metering and trial | Simulator monthly calculation uses configuration/base and feature price rules, annual=12×monthly−whole-MAD discounted savings, trial and usage show companies counters, quotas and remaining, usage warning at used÷limit≥0.8. Subscription/admin amounts use recorded amounts and plan quote. | src/lib/pricing.ts · calculatePricing, src/app/tarifs/PricingSimulator.tsx, src/lib/{usage,trial-limits,plan-entitlements}.ts, src/app/(app)/settings/AbonnementTab.tsx, src/app/api/admin/subscriptions/[id]/payment/route.ts. |
| Admin reports, notifications, queue/list counts and export | admin_product_report filters created/action dates across accounts and activity and emits new, activated, active and unattributed counts, adminNavigationCounts queries head count for pending product work. AI usage = grouped request count, calls, measured cost sum, incomplete/failure counts, average/95th percentile over complete requests, screen projects average×1,000. AI token cost is provider input/output/cache tokens × model rates with USD conversion by million, rounded at 10 decimals. Admin CSV emits stored rows, not a financial statement. Notification counts use recipient/read filters. Table selection/pagination/list badges count loaded or selected rows or SQL count according to component. | SQL 136 and 138, src/lib/{admin-report,admin-data,ai-chat-cost}.ts, src/app/admin/ai-usage/page.tsx, src/app/api/{notifications/count,admin/export/[type]}/route.ts and src/components/TableBulkActions.tsx. Aggregate semantics on live data **UNVERIFIED**. |

### Additional display variants and count units

| Metric | Formula and location |
|---|---|
| Business TB revenue chart peak share | max nonnegative bucket cents, select first matching date, peak÷period chart total when denominator is valid. Compact labels and formatted percent only. Browser src/app/(app)/dashboard/RevenueChart.tsx · RevenueChart. OverviewCardStack.tsx has total Movement = in+out and average = total/count, but no current JSX reference found in src, so these are dormant calculations. |
| Client profile | Invoices.count counts all facture/null type including drafts. Documents.count is all linked documents, billed TTC = Σ stored total of non-draft/non-cancelled invoices by original currency, credit notes excluded. Current outstanding/overdue derived from server receivables filtered to stable client ID, browser adds remaining amounts. src/app/(app)/clients/ClientProfile.tsx · ClientProfile. |
| Supplier profile | All linked documents and pending count based on supplierSummaries identity, purchases TTC = Σ supplierDocumentBalance.total for matched non-avoir receipt rows, matched avoir TTC displayed separately, outstanding and overdue sum displayed remaining by currency. Profile does not net shown credits against debt. src/app/(app)/achats/fournisseurs/SupplierProfile.tsx · SupplierProfile. |
| Bank allocation dialog | Already allocated = Σ confirmed invoice_payments.montant linked to movement. Available = max(abs(stored amount)−allocated,0), selected = Σ entered candidate values, free after selection is available−selected subject to tolerance. Candidate clients use total−montant_recu with floors and no credit adjustment, supplier candidates abs(OCR amount)−OCR paid, with dates/reference/text contributing matching scores. Exact selected-document count is array length. Server src/app/api/payment-allocations/route.ts · GET/candidateScore, browser src/app/(app)/transactions/AllocateTransactionModal.tsx. |
| Dossier export preview | loadStats queries the same customer/supplier populations described above for invoice and expense counts/TTC and collected/estimated TVA. UI uses selection Set size for number of output types. Preview tolerates query result absence, while generatePackage checks errors. Both are separate reads. src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx. |
| Bank chart subtotals | Total in/out = sum of already-centime-valued day points over displayed history, net is the difference where used. src/app/(app)/comptes-bancaires/BankMovementChart.tsx · BankMovementChart, treasury data.server.ts · loadRecentBankMovements. |
| Preflight row/file counts | For CSV preflight dataRows = nonblank physical lines minus header, floored at zero. This can differ from logical records for multiline fields. Document and bank selection counts reflect actual accepted queue/result arrays rather than source truth. src/app/api/import/preflight/route.ts · POST, BankImportModal and BulkInvoiceImportModal. |
| Pricing simulator subtotals | Entreprise base = workspaces×299, cabinet base = 899, extra cabinet dossiers beyond 10 ×190, extra accounting users beyond included ×99 and extra connected cabinet clients ×49. OCR free blocks = (max(10,dossiers) for cabinet or workspaces)×100, overage = ceil(max(requested−included,0)÷100)×75. Payroll currently zero. Annual total = 12×monthly−round(12×monthly×10%). Source src/lib/pricing.ts · PRICING_RULES/calculatePricing. Admin package quote uses separate rounding at two decimals in src/lib/admin-packages.ts · newPackageQuote. |
| Marketing/demo values | Public component examples such as invoice TTC 14,400 and illustrated cash KPI 318,400 are literals, traceable only to snippet copy. They are not calculated from customer records. src/components/home/WorkflowShowcase.tsx. Fixed numerical claims in other public editorial copy require source attribution before being used as product evidence, **UNVERIFIED**. |

## 2. Duplicated formulas and concrete disagreements

The examples are synthetic amounts in MAD unless a currency is given. The right-hand column identifies intentional differences as well as errors. For groups sharing a helper, the relevant pairs share its arithmetic and can still differ in input population.

| Metric family and implementations | Same or different | Minimal example |
|---|---|---|
| Client outstanding: business/dossier Recouvrement, TB, Ventes, invoice detail and assistant vs invoice status fields and payment-deadline workbook | Current views share getCustomerReceivables and temporal rules. The workbook uses issue date, has no credit subtraction and prefers the stored summary totalPaid. Manual RPC summary uses payments only. See src/lib/{customer-receivables,customer-receivables.server,payment-deadlines-export}.ts, SQL 106, and the usage sites in §1. | Invoice 1,200, confirmed payment 600, linked issued credit 240: current debt 360, workbook and current manual payment rollup can show 600. A full credit with no payment can settle current debt while payment progress remains 0%. |
| Settlement ceilings: invoice payment POST and SQL, bank allocation RPC, chat confirm, Manza workflow | Ordinary customer payment and allocation compare cash payment sums to gross invoice total with a cent tolerance. Chat subtracts final linked credits and checks exact remaining inside an action. Provider link uses verified remaining but settlement goes through a distinct adapter. See src/app/api/{invoice-payments,payment-allocations}/route.ts, SQL 076, 106, 134, src/lib/manza.server.ts. | Invoice 1,000 with credit 400, no collections: chat allows at most 600. An ordinary recording of 900 passes gross ceiling. Actual cash then exceeds net receivable by 300 while remaining displays zero. |
| Client cash collected: Ventes, invoice/receivable details vs assistant period answer vs payment XLSX | Ventes uses all eligible received through today, invoice detail per invoice, assistant uses confirmed payment date and limits range, XLSX legacy fields/history by invoice issue date. See Ventes summarizeBalances, calculateCustomerReceivables, loadFinancialPeriod and buildClientPaymentDeadlineRows. | January invoice paid in February for 800, with a March report date: Ventes shows 800 received, assistant January 0 and February 800, February issue-date workbook omits the invoice. Legitimate basis difference if labels make it clear. |
| Client due soon: TB balance card, drawer, Ventes and recouvrement tabs | TB drawer uses inclusive rolling today+7, dashboard card and sales use Monday buckets, Recouvrement uses local date/status filtering from same evidence. Same financial amounts under identical membership, distinct timing groups. | Friday 20 November 2026: invoice due Wednesday 25 November is in rolling seven days and next week, absent from this-week bucket. See dashboard OutstandingInvoices, summarizeInvoiceBalances, summarizeBalances and SuiviClient.tsx. |
| Overdue current totals vs aging tables | Same canonical client source, aging discards balances ≤0.01 and groups on names. Supplier aging uses its separate paid/amount rules. | Invoice remainder 0.01 after payment can contribute to overdue count/current balance and disappear from aging. Two distinct customers with identical names can share one aging row. See calculateCustomerReceivables and SuiviClient.tsx · AgingTable. |
| Supplier TTC, remaining and count: TB/supplier profile vs À payer vs payment export vs processed purchases | Dashboard/profile prioritize OCR amount_ttc, round to cents, and have date/document eligibility. À payer and supplier deadlines use legacy amount magnitude. Paid markers/summary are denormalized, supplier credit table is separate. Processed purchase list uses monetary helper. See src/lib/supplier-profiles.ts · supplierDocumentBalance, SuiviClient.tsx · supplierTotal/isSupplierPaid, src/lib/payment-deadlines-export.ts, src/app/(app)/inbox/page.tsx · computeAmounts. | Legacy receipt with OCR amount −120, amount_ttc 150, no payment: À payer/export TTC 120, dashboard outstanding 150 if eligible. A linked finalized supplier credit of 20 does not reduce either payable projection via these formulas. |
| Revenue HT: business TB, dossier TB, business summary export, dossier summary | Business TB gross issued factura HT (includes null type), no credits. Dossier TB admits all non-draft/cancelled loaded types. Business summary from 7 account net, excludes financial discount posted elsewhere. Dossier summary TTC sums all eligible types positively. See business dashboard buildRevenueViews, DossierDashboard, business/dossier generatePackage. | Sole invoice gross HT 1,000, commercial discount 100, net VAT 180 and TTC 1,080. TB 1,000 gross, business booked 7-class net 900 if discount code starts with 7, dossier TTC summary 1,080. An issued avoir or quote can enlarge the dossier summary further. |
| Charges, cash net and flow: TB spending, Analyse, Trésorerie, dossier TB, assistant, accounting summary | Analyse and treasury cash share transfer removal/magnitude rules for eligible same period/currency, but cover different cutoffs and value/zero rules. TB spending is only top six in one currency. Assistant includes transfers and signs income literally. Dossier TB aggregates all selected transactions in float and is not currency-aware. Ledger net 6/7 is a different basis. See buildTransactionInsights, RecordedCashFlowsPage, DossierDashboard, calculateFinancialTotals, generatePackage. | Same period income 500 and classified transfer out 300, no other record: Analyse and Trésorerie net 500, assistant net 200, dossier TB net 200. Cash income from capital can be 500 alongside 0 class-7 revenue. |
| Reconciliation count: Rapprochement/TB and Analyse matching | Rapprochement compares bank postings by row identity, direction and ledger amount, TB adds its month groups. Analyse tests confirmed document settlement amount or no-invoice exception, it does not test bank GL. See bank-reconciliation.ts and transaction-insights.ts. | An imported 100 debit with allocation of 100 and no bank posting is matched in Analyse and unposted in Rapprochement. With 100 of missing postings in each direction, net difference 0 still has two issues. |
| Ledger amounts and rows: business Écritures, automatiques, assistant and ZIP | Ordinary Écritures accepts any saved journal row then suppresses derived fallback, or invents preview when none, automatic list excludes manual including validated, export includes validated manual and nonmanual, assistant explicitly scopes and pages while ZIP is unpaged. See EcrituresPage, AutomaticEntriesPage, generatePackage, loadBusinessExport. | No VT saved, one draft of 1,200: Écritures may show debit 1,200 / credit from projected sales, automatic list and ledger export show zero corresponding sources. Adding one saved unrelated VT row suppresses all synthetic VT previews. |
| Dossier ledger vs dossier export vs assistant | Dossier Écritures/ZIP prefer dossier_ecritures, new posting RPC writes ecritures_comptables.dossier_id. Dossier sales and purchase sheets independently use documents/transactions. Assistant dossier ledger reads the new table. See DossierEcrituresPage, ExportClient, loadBusinessExport and SQL 103. | Recent valid dossier booking with no legacy row: assistant sees it, dossier grand livre can be empty. A sent quote shows up as a sale in dossier sheet with no booking. |
| TVA: PDF displayed by rate vs ledger vs assistant issued VAT vs dossier TVA PDF | Single invoice PDF reconciles rate buckets to stored tax. Ledger credits its tax buckets. Assistant period signs eligible invoice tax minus client credits, while dossier VAT PDF sums all non-draft/cancelled invoice tax positively and estimates deduction from expenses. Aggregation helpers can prorate cash basis but dossier PDF does not use them. See invoiceVatBreakdown, bookSalesInvoice, loadFinancialPeriod and ExportClient.generatePackage. | Issued VAT 200, issued linked credit VAT 40, sent quote VAT 60, no deductible amounts: assistant 160, dossier recap 300. Neither figure alone verifies payable TVA. |
| VAT on quote/credit, invoice editor, OCR, agent and booking | Quote/standard credit form raw line sums and DB scale, invoice editor runs aggregate rounding and discount, OCR may infer missing fields, agent supports TTC inversion, ledger rounds already-derived lines and PDF allocates differences. See §3. | Three lines of 0.03 at 20% produce 0.02 aggregate tax, 0.03 when each tax is displayed/rounded to 0.01. DB-scale fields can fail the saved HT + VAT = TTC identity when independently rounded. |
| Bank account closing, forecast opening, Rapprochement and cash flows | Current balance is a stored snapshot. Forecast applies scheduled movements to snapshot, no actual roll-forward, cash flows sum movements, Rapprochement compares ledger postings and separate closing snapshots. See loadBankBalances, buildCashForecast, loadBankReconciliation and RecordedCashFlowsPage. | Prior closing 1,000, recorded cash outflow 300 before forecast start, no forecast items: displayed opening forecast 1,000 with stale indication, implied roll-forward 700 if the same account/outflow is valid. |
| Customer cash flow from orders/provider vs ledger and receivables | YouCan subtotal/paid-order gross and Manza provider status summarize providers. Neither whole paid-order total nor an accepted link is confirmed accounting payment evidence. See SQL 139, src/lib/manza.server.ts and calculateCustomerReceivables. | YouCan order marked paid for 250 with no confirmed Mohasib allocation: order screen 250, Mohasib current received 0. This is legitimate with distinct labels. |
| Published document PDF vs private document PDF | Same renderer but public input does not map the same VAT treatment, payment method and dossier issuer, both use MAD formatting. See src/app/f/[shortId]/route.ts and src/app/api/invoices/[id]/pdf/route.ts. | Same 0%-rated dossier invoice can show incomplete or different fiscal/payment context in public share. An imported EUR total 100 can be printed as 100 MAD by both. |

## 3. Money storage, floating point and rounding

| Source | Actual storage and conversion |
|---|---|
| Issued invoice and movements | invoices.subtotal/tax_amount/total, transactions.amount = NUMERIC(12,2), invoice tax_rate NUMERIC(5,2), invoice items JSONB including line price, amount and rate. Supplier credit montant_ht/tva_amount/total NUMERIC(12,2). See supabase/migrations/001_init.sql, 023_avoirs.sql and 096_invoice_discount_types.sql. |
| Purchase OCR and transaction tax | receipts.ocr_data JSONB, retained model amount, extracted/confirmed tax and payment summary keys. Legacy/current amount can differ. transactions.tax_rate/tax_amount/amount_ht unscaled numeric from 036. See 002_receipts.sql, 036_transaction_tax_details.sql and src/lib/document-ocr-upload.ts. |
| Ledger, payment, bank, forecasts | ecritures_comptables and dossier_ecritures debit/credit NUMERIC(15,2). invoice_payments.montant NUMERIC(12,2). Legacy bank_statement_lines and bank_statements amounts use unscaled numeric. treasury_accounts.current_balance and treasury_expected_movements.amount NUMERIC(15,2), transactions.statement_balance_after NUMERIC(15,2). See migrations 010,013,016,076,088,146,148. |
| Commerce and operational figures | Stock quantity/delta integer-like intent but schema numeric scale 3. Provider values preserve their own currency fields and numeric amounts. Product limits and event counts use integer/counts, AI usage costs retain fractional USD. See SQL 136, 139, 140, 144–146 and src/lib/ai-chat-cost.ts. |
| JS model | Number, parseFloat, native operators and toFixed/Intl are used throughout. Centime conversions improve accumulation in TB, Analyse, reconciliation, forecast and receivables, but first convert through binary64. financialCents checks safe integer on amount and final sum. Some other components only bound a single item. Browser totals/exports and ledger generation still use decimal floats extensively. See appendix for exact source lines. |

**Rounding rules by path**

- **Sales editor:** NewInvoiceForm and EditInvoiceForm sum unrounded line HT/TVA, round discounted tax/net HT/TTC through computeInvoiceDiscount, separately store gross subtotal at SQL scale and keep JSON item precision. No per-line tax rounding in the persisted formula. Displayed line math may be formatted with a different minimum/maximum setting. See src/lib/invoice-discounts.ts and both editor components.
- **Quote and manual client avoir:** NewDevisForm and NewAvoirForm sum unrounded line HT and tax, TTC=HT+TVA before independent database quantization. They do not call the invoice discount helper. NewAvoirFournisseurForm calculates TVA = HT×rate/100 and adds it without coordinating DB rounding. See their declarations around totalHT or montantHt and migrations 001/023.
- **AI-assisted invoice and corrections:** calculateAgentInvoiceAmounts separately rounds base, VAT and total, for TTC input base derives from TTC/(1+r) and total uses input. src/lib/invoice-correction.ts accepts only supported evidence/rounded interpretations before calculating signed centime differences. Quote conversion copies totals to invoice without recalculating or copying every metadata field. See src/lib/chat-agent.ts, src/lib/invoice-correction.ts and src/app/api/devis/[id]/convert/route.ts.
- **Purchases:** computePurchaseAmounts uses abs and R2, among explicit gross HT/discount/by-tax inputs, arithmetic trusts explicit VAT or reconstructs it from TTC/rate, capped at TTC. HT-mode UI derives net base, VAT and TTC in steps, TTC mode computes implied tax/HT. OCR can fill missing rate from evidence or default to 20 for supplier invoices. See src/lib/{purchase-booking,ocr-engine}.ts and Inbox computeReviewAmounts.
- **PDF/ledger:** invoiceVatBreakdown prorates net base across eligible line-rate buckets, then adjusts the largest rounded bucket for the residual. bookSalesInvoice separately rounds revenue HT per rate, then insertEntries rounds every debit/credit again. Both validators tolerate >0.01 as failure rather than exact-cent equality. SQL 103 sums the raw incoming numeric payload before column assignment rounds each line. The normal server engine pre-rounds payload rows. See src/lib/{tva-invoice-aggregation,accounting-engine}.ts and 103_atomic_accounting_booking.sql.
- **Consequences confirmed by standalone arithmetic:** JS R2(1.005)=1.00 and R2(10.075)=10.07. PGlite exact numeric round(1.005,2)=1.01. Numeric HT=0.025, tax=0.005 and TTC=0.03 round independently to 0.03, 0.01 and 0.03, a one-cent failure of the identity. A raw balanced batch with debits 0.004+0.004 and credit 0.008 has stored totals 0.00 and 0.01 at scale two. These calculations verified rounding semantics only, without replaying production migrations or posting records.
- **Presentation:** formatCurrency uses fr-MA/currency, fmtAmt in generateInvoicePDF hardcodes MAD, summaries often use minimum two digits without an exact common formatting policy. toFixed and Intl do not validate the source amount. The appendices enumerate explicit calls and likely financial arithmetic sites.

## 4. Invariants and their enforcement

| Invariant | Enforcement level today | Gaps |
|---|---|---|
| Debits = credits per entry/batch | **DB RPC + server, approximate**. book_accounting_entries validates source keys, minimum two rows, side signs and rejects imbalance >0.01. validateBalance mirrors the tolerance before rounded insert. | No exact stored batch-sum enforcement located. The DB sum precedes numeric column rounding. Application permissions/policies and alternate paths are not a universal aggregate constraint. See SQL 016 and 103, src/lib/accounting-engine.ts · validateBalance, insertEntries. |
| HT + TVA = TTC (net of reductions) | **UI/server calculation on selected routes only**. Editors compute, booking validates debit/credit consistency with tolerances. validate_invoice_vat_treatment checks declared tax treatment. | No general equality or immutable canonical amounts constraint identified. Import accepts conflicts when fields are supplied. OCR may reconstruct values with evidence gap. Loss through independent DB rounding possible. See SQL 001/107, client-invoice-import normalizeClientInvoiceExtraction, purchase-booking helpers. |
| Payments ≤ net invoice, outstanding = invoice−cash−credits | **DB RPC partial + read-side reconciliation**. SQL 106 cash sum vs gross; 076 transaction/target caps on applicable allocation, chat 134 exact credit-aware and stale guard. Client receivables recalculates and floors. | Gross upper limit plus tolerance permits collection above net debt, legacy summaries and vendor credits differ, no universal net sum constraint found. See src/app/api/invoice-payments/route.ts and SQL 076,106,108,134. |
| Dashboard/analysis equals ledger for same scope/date and basis | **Unenforced**. Distinct source types (invoice issue, transaction recording, confirmed payment, ledger movement, and supplier OCR), plus silent differences documented in §2. | Separate canonical basis IDs and tie-out figures are needed. See business dashboard, Analyse, exports and financial-period.server.ts. |
| Opening + signed bank movements = closing | **Unenforced in active import**. High-confidence classification, date/amount schema and optional printed balance recorded. Reconciliation compares import against ledger, not arithmetic of statement. | No end-to-end opening/closing or running-balance continuity gate. Legacy columns permit storage. See src/lib/bank-statement-verification.ts, import/bank-statement POST, BankImportModal, migration 010. |
| Booking idempotency by underlying source | **DB RPC by scoped source type + source ID**, unique partial indexes on accounting_booking_batches. isAlreadyBooked is pre-check for older paths. Recurrence unique source/period in 142. Chat actions and supplier payment request IDs have replay protection. | This does not dedupe two receipt/transaction IDs sourced from the same physical document. Ordinary invoice payment does not pass a request ID. Quote conversion independently inserts and links. See SQL 103,108,134–135,142, book* functions and convert route. |
| Issued documents immutable, credit note linked correctly | **DB trigger partial**. SQL 105 blocks updates to enumerated economic fields for finalized invoices, protects selected deletion via RLS. 107 adds treatment constraints, 108/111 require booking evidence for credit issue; 135 validates linked source for chat correction. | Credit issue lifecycle trigger does not generally validate cumulative amount, comparable rates, same-client relationship or immutable link, receivables reject mismatch at read time. Optional manual creation allows no original. Status and recipient-related mutable fields require explicit policy. See NewAvoirForm, SQL 023,105,107,108,111,135. |
| Period locks respected by all write paths | **Server checks on selected endpoints, DB on selected credit/chat paths**. enforcePeriodLock wraps audit.checkPeriodLocked for invoice/purchase/bank booking and manual payments. Credit-note finalizers and chat actions have own SQL guards. | Base book_accounting_entries and record_invoice_payment, and allocation confirm, lack common lock engine. Quote conversion and bank browser insertion do not use the guard. checkPeriodLocked ignores query error by inferring unlocked from null data and does not match all SQL unlock semantics. See src/lib/{period-check,audit}.ts, accounting/book, invoice-payments, SQL 076,103,105,106,108,111,112,134,135. |

## 5. AI-extracted numbers, from evidence to ledger

| Path | Validation actually performed | Can a wrong value post? |
|---|---|---|
| Purchase upload / mailbox | Classifier assigns area, document kind and confidence. normalizeMainResponse parses amounts, records field confidence, preserves raw supplied total/HT/TVA where provided, and may infer/default a rate, amount or due date. Source and OCR JSON persisted to receipt. Lower-confidence numeric retry can replace missing amount. See src/lib/{ocr-engine,document-ocr-upload,email-sync}.ts. | Yes. Model confidence is not a validated probability. A wrong but internally plausible 1,200 instead of 120 can pass normalization and later arithmetic. |
| Purchase review → posting | Inbox editing recomputes purchase from the reviewed HT (or TTC for designated types), warnings show extracted/edited discrepancies, not a mandatory comparison to source. POST /api/accounting/book validates receipt/workspace/date/type, calls computePurchaseAmounts and bookPurchaseInvoice, then finalized purchase uses atomic receipt/ledger call. Keeper entry: debit net commercial HT + recoverable tax, credit TTC to supplier and settlement discount to its account. See Inbox computeReviewAmounts, ReceiptCard, confirmation handler, src/lib/accounting-engine.ts · bookPurchaseInvoice and SQL 112. | A materially unbalanced explicit set normally fails the engine/RPC. A recomputed or coherent but false set can post, as can a one-cent imbalance subject to tolerance. Entering HT 900 for a receipt actually at 100 with rate 20 creates balanced but wrong TTC 1,080. A sign interpreted via abs can hide a misclassified credit memo. |
| Sales invoice OCR/row import | normalizeClientInvoiceExtraction R2(abs(value)), derives absent tax/subtotal/rate, preserves conflicting positive fields, app persists imported records under POST /api/invoices/import. UI may re-finalize later via regular path. | The conflicting imported draft can display/export where admitted or later fail booking when ledger does not balance. General equality across import entry points is absent. Trace imported status and subsequent posting separately. |
| Statement input → preview | Model obtains candidate rows/dates/debit/credit/amount and optional running/closing balances. Verified bank classification gates recognized statement paths, normalizeTxs signs rows, defaults invalid/missing dates in normalizeDate and removes zeros. Combined chunks take a later reported closing, import intentionally preserves apparent identical source rows. Spreadsheet extraction likewise supplies candidates. See src/app/api/import/bank-statement/route.ts · normalizeDate, normalizeAmount, normalizeTxs, extractPdfChunk, combineStatementDetails, POST. | Yes. If OCR omits a debit or turns it into a credit, row shape remains plausible. Opening 1,000, extracted selected net +170 and printed close 1,210 leave a 40 mismatch that does not prohibit import. A malformed date may become UTC today and misstate the period. |
| Statement confirmation → ledger | BankImportModal doImport converts signs to direction with absolute amount, inserts selected transactions first, uploads archive separately, preserves optional running balance. Existing-set duplicate key is a heuristic. Later human review and bookBankTransaction generate GL sides and enforce posting permission, not fidelity to printed page. | Yes. Duplicates admitted in the same batch or concurrent imports are distinct transaction IDs, booking idempotency does not dedupe those IDs. Partial failure can leave movements without the source statement. See BankImportModal, src/app/api/accounting/book/route.ts and src/lib/accounting-engine.ts · bookBankTransaction. |
| Assistant narrative | Uses queried sources for deterministic tools, then renders model-chosen natural-language values. It cannot independently cross-check OCR or establish actual performance. | Generated statements may transpose or combine amounts incorrectly even when tools returned correct numbers. Live error rate, provider recall/precision and model rounding behavior **UNVERIFIED**. See src/app/api/chat/route.ts and src/lib/financial-period.server.ts. |

## 6. Edge case matrix

| Case | Current behavior and evidence |
|---|---|
| Partial payment / exact 0.01 residual | Canonical receivables keeps residual >0, whereas ordinary RPC and ageing apply 0.01 tolerances and may label paid/drop the balance. 99.99 paid on 100 can yield paid status and remaining 0.01. See SQL 106, calculateCustomerReceivables, SuiviClient AgingTable. |
| Overpayments, refunds and excess credits | Current debtor view floors at zero and warns, no cross-invoice offset. Ordinary API cap gross and accepts 0.01 excess. Payment tool and corrections do not execute refunds. Provider flagged-refund order count separate, customer refund liability/automatic reversal coverage **UNVERIFIED**. See src/lib/customer-receivables.ts, SQL 106/134/135 and SQL 139. |
| Credit notes | Client credits reduce current same-customer debt only if linked and issued. Sales totals and payment exports diverge. Manual supplier credit produces ledger lines, but payable screens use receipts’ mutable summary and do not sum supplier credits. See src/lib/{customer-receivables,accounting-engine,supplier-profiles}.ts and dossier ExportClient. |
| Mixed rates / zero / exempt | Invoice editor uses weighted stored header rate and line VAT values, PDF soft-spreads residual by tax bucket. Trigger 107 restricts zero-rated treatment for finalized invoices. Dossier VAT export ignores that basis. Benefit and tax-point legality **UNVERIFIED**. See §3 and src/lib/tva-invoice-aggregation.ts. |
| Discounts and stamp duty | Invoice helper prorates discount over gross VAT. Purchase commercial reductions net expense, settlement discounts change separate account. Tableau HT is gross, summary business class net depends on account. No usage of src/lib/stamp-duty.ts by the active display/posting code was found by name search. See src/lib/{invoice-discounts,purchase-booking,accounting-engine,stamp-duty}.ts. |
| Many rows / pagination | TVA and centimes accumulation are not uniform. Browser business and dossier exports, manual journal sources and some dossier reads lack paging. Assistant limits export to 10,000 rows with explicit failure, customer evidence loaders page in batches without a fixed DB transaction snapshot. UI/assistant totals can diverge due to truncation or concurrent source mutation. See export generatePackage, ÉcrituresPage, loadBusinessExport, getCustomerReceivables. |
| Negative / 0 / absent numbers | Amounts may be abs-converted or replaced with zero, bank ingestion drops zero, Analyse counts zero candidates, assistant income keeps sign, GL RPC denies two-sided or negative input. Legacy closing 0 is treated as unknown in loadBankBalances while parsed archive close 0 is representable. See normalizeTxs, buildTransactionInsights, financialCents, banking data.server, SQL 103. |
| Period and timezone | Casablanca today in receivables, dashboard, treasury and assistant. Invoice lists use UTC ISO today in some filters, global period uses local JS date construction, journal default uses server process zone, OCR malformed-date fallback UTC. On 1 Jun 2026 at 00:30 Casablanca (31 May at 23:30Z), these can pick different due months/status. Compare src/lib/{customer-receivables,global-period,dashboard-deadlines}.ts, src/app/(app)/{invoices,ecritures}/page.tsx, bank normalizeDate. |
| Draft, cancelled, deleted | Most financial homes filter draft/cancelled. Écritures fallback includes all invoice types/states in range and dossier docs query includes quotes/positively signed credit notes. Deleting a draft can leave a numbering gap, historic audit payloads can retain old amounts. Current receivables never replays prior states. See EcrituresPage, ExportClient, document-numbers, SQL 051/105 and customer-receivables. |
| Concurrency and retries | Atomic booking and chat action replay guard a source ID. Payments serialized by invoice where RPC locks, but replayed ordinary payments while under cap can both create evidence. Bank imports are separate insert/archive and approximate duplicate check. Invoice numbering scans max and retries duplicate once, issue time numbering ordering and gaps remain open. See SQL 103/106/134, BankImportModal, src/lib/document-numbers.ts and NewInvoiceForm. |

## 7. Calculation tests and evidence quality

**Executed:** npm test -- --no-cache, 894 tests passed across 126 passing files, one failed suite out of 127. The failed test module is src/app/api/integrations/youcan/callback/route.test.ts (alias @/lib/workspace-integrations fails to load). Arithmetic spot checks used standalone Node expressions and in-memory PGlite SELECT calculations in §3. No coverage tool or live Supabase was used. Authenticated browser and provider tests are **UNVERIFIED**.

**Cross-surface spot checks using the actual source helpers.** An in-memory TypeScript harness passed the same MAD 500 receipt and MAD 300 internal outflow to buildTransactionInsights and calculateFinancialTotals. They returned net 500 and 200 respectively. The same MAD 1,200 invoice, 600 confirmed payment and 240 linked credit produced 360 in calculateCustomerReceivables and 600 in the deadline workbook row generated by buildClientPaymentDeadlineRows. computePurchaseAmounts retained TTC 121 for explicit HT 100 and tax 20, so the proposed purchase debit was 120, a difference the engine rejects. These checks verify the helper outputs with synthetic data. SQL and rendered exports were inspected at source level.

| Existing test files or families | Expected-value quality and remaining gap |
|---|---|
| src/lib/{financial-summary,customer-receivables,dashboard-invoice-balances,transaction-insights}.test.ts | Explicit fixture amounts and counts independently specified, including month boundaries, partials, credit/received separation, currency refusal, transfers and matches. Individual functions pass. No shared case runs workspace, ledger, workbook, and assistant together. No evidence of a concurrent snapshot consistency test. |
| src/lib/{cash-forecast,bank-reconciliation,bank-statement-verification,bank-statement-chunks,bank-transaction-category}.test.ts | Fixture outcomes for cents, negative/unknown balance, validation and reconciliation identity rather than recalculating base expectation via the same helper. Statement verification test asserts category/high-confidence shape and deterministic detection. No test found for opening/closing and continuity of the actual import → archive → posting workflow. |
| src/lib/{accounting-engine,accounting-settings,invoice-accounting-lifecycle,invoice-booking-client,payment-allocation-safety,transaction-review}.test.ts | Engine mocks check journal/account/money/RPC payload with literal expectations. Lifecycle tests status rules. Allocation safety uses source guards. These cannot prove transaction isolation, exact persisted balances or DB policies. |
| src/lib/{invoice-discounts,tva-invoice-aggregation,tax,invoice-correction,chat-agent,client-invoice-import}.test.ts | Explicit discounted tax, correction, turnover, zero-rate and cash/debit basis expectations. Import cases cover missing-field derivation. No independent accounting reference or property test across UI, DB scale, PDF and ledger for multi-rate precision extremes or all-parts-present conflicting imports. |
| src/lib/{payment-deadlines-export,invoice-payment-client,invoice-search.server,chat-business.server,chat-workflows.server}.test.ts, src/app/api/chat/business-export/route.test.ts | Payment workbook tests use explicit partial/delay cells and allocations/legacy precedence. Workflow tests assert actions and state under mocks. No shared paid/credits fixture spanning all three collection write paths plus printed XLSX, or cross-tenant read suite on a real migrated DB in this run. |
| src/lib/{invoice-recurrence-db,stock-movements-db,treasury-forecast-db}.test.ts, supabase/tests/security_advisor.sql | Embedded DB tests assert actual outcomes within their fixture databases. They do not replay all production schema, validate invoices/journal aggregate tie-out, or replace deployment verification. The e2e suite at tests/e2e/authenticated-accounting-corpus.spec.ts requires a disposable authenticated target and was not executed. |
| src/lib/{ocr-engine,ocr-sections,bank-import-limits,ai-chat-cost}.test.ts and scripts/benchmark-bank-ocr.test.mjs | Mocks/fixtures exercise normalization, routing, model accounting and limits with explicit values. Main npm test targets src, script-level benchmark test scope is separate. No independently annotated OCR/LLM corpus or measured field-level precision/recall was used. |
| src/app/tarifs/pricing-engine.test.ts, src/lib/{manza,youcan}.test.ts, src/app/api/invoices/[id]/pdf/route.test.ts | Deterministic pricing and adapter assertions and PDF route contracts. No file-level test found that extracts rendered MAD/EUR figures from both public and private reports and reconciles to persisted values. |

## 8. Ranked findings and remediation

Priority considers misstated balances, unsupported payment/ledger operations and user reliance on exports. Examples point to source logic and are hypothetical unless identified as a local arithmetic check.

| Rank | Finding, file/function and why the figure can be wrong | Concrete example | Proposed fix |
|---|---|---|---|
| Critical 1 | **Dossier accounting exports can materially overstate sales/TVA and omit real postings.** src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx · generatePackage/loadStats reads raw invoices, expenses and legacy ledger. Positive credits and quotes are treated as sales. “TVA nette due” subtracts estimated tax rather than verified deduction evidence. | VAT 200, credit VAT 40, quote VAT 60 = printed collected 300 vs issued VAT net 160. Expense TTC 120 with no tax evidence yields an estimated 20 deductible by fallback. Current dossier ledger can be empty in the legacy grand livre. | Disable statutory-style labels for that recap until verified. Use one scoped posted ledger export, typed documents and signed reversals, validated deductible VAT and tax-point rules. Tie all artifacts to the same snapshot. |
| Critical 2 | **A confirmed credit does not cap ordinary cash collection.** src/app/api/invoice-payments/route.ts · POST, SQL 106 record_invoice_payment and SQL 076 confirm_payment_allocations compare against gross total, SQL 134 is credit-aware. | 1,000 invoice with 400 finalized credit: 900 can pass manual cap, although remaining is 600. Read views floor remainder to zero and warn rather than representing refund liability. | Use one DB lock and exact centime cap across all manual, bank, assistant and provider routes. Serialize with credit issuance. Model overpayment distinctly with a liability/refund allocation and request ID. |
| High 1 | **Locks are route-specific and can fail open.** src/lib/audit.ts · checkPeriodLocked ignores query error, and base SQL 103/106 and allocation SQL 076 lack a shared lock check. | An April entry fails through a correctly locked server path but a distinct permitted booking or allocation path has no equivalent lock check. App/DB behavior for unlocked rows also differs. | Add one transaction-level predicate to every financial mutation, with fail-closed read errors and identical lock/unlock scope. Require a reversal in an open period for a locked original. |
| High 2 | **Quote conversion can produce billed values without accounting evidence.** src/app/api/devis/[id]/convert/route.ts · POST inserts status sent, independently links the quote, then tries a relative server-side fetch to book and ignores rejection. It does not guard an already-converted state. | Sent invoice 1,200 appears in billed views while VT ledger stays unchanged. Repeating conversion can produce a second 1,200 invoice. | Convert and finalize atomically from an eligible quote, via idempotent source ID and one result containing booking proof. Preserve exact fiscal amounts and metadata. |
| High 3 | **Imported bank totals are not verified against bank balances.** src/app/api/import/bank-statement/route.ts · normalizeTxs/normalizeDate, BankImportModal · duplicateKey/doImport, src/lib/bank-statement-verification.ts. | Opening 1,000, extracted moves +170, printed close 1,210. A missing 40 can reach the accounting queue. Or two genuine same-day same-amount debits are not distinguished by the existing-set heuristic. | Store statement fingerprint and pages/row identifiers, signed opening/closing and running evidence, check continuity and conservation by account/currency, require explicit exception resolution. Use a transactional import manifest and stable idempotency keys. |
| High 4 | **Same report can combine different currencies or relabel them MAD.** Business TB getInvoicedAmounts and buildRevenueViews, DossierDashboard, export generatePackage, src/lib/pdf/generateInvoicePDF.ts · fmtAmt. | 100 MAD invoice plus 100 EUR invoice can appear as 200 MAD in gross billed HT. An imported invoice of 100 EUR can produce a PDF of 100 MAD. | Require currency for every amount and arithmetic bucket, preserve currency in ledger/report contracts, implement accountant-approved FX only where needed, and reject mixed-currency operands in shared metrics. |
| High 5 | **Synthetic Écritures rows look like accounting.** src/app/(app)/ecritures/page.tsx · EcrituresPage and dossier DossierEcrituresPage synthesize VT without status/type filters in an empty journal. | A draft of 1,200 appears as 1,200 debited in ordinary Écritures, automated journal, actual ledger and posted export have zero for the document. | Show only stored lines in official journals. Move suggested rows to a separate labeled queue with explicit status/count and traceability. Unify dossier ledger table. |
| High 6 | **Amounts can balance before persistence and diverge after rounding.** SQL 103 book_accounting_entries and TS accounting-engine validateBalance/insertEntries allow one cent or aggregate raw rows first. SQL 001/016 and quote/credit forms independently quantize values. | Exact raw debit 0.008 vs credit 0.008 from three lines persists as debit 0.00 vs credit 0.01. JS R2 and PostgreSQL round disagree on 1.005. | One decimal quantization contract. Quantize stored line amounts before validation, require exact equality of persistable cents in DB and handle explicit rounding residuals on a designated line/account. Validate net HT+VAT=TTC before finalization. |
| High 7 | **Unpaged financial outputs and moving inputs can omit rows silently.** Business and dossier generatePackage and DossierDashboard page loader issue unpaged financial reads, getCustomerReceivables and exports run multiple evidence queries. | A month spanning 1,500 ledger rows can receive a capped first page and print its debit/credit subtotal as the entire month if server limit is 1,000. That configured cap and production prevalence are **UNVERIFIED**. | Make all material export reads server-side with an explicit snapshot and deterministic continuation, verify row counts/continuity, and write rows/query/basis checksum to export metadata. |
| Medium 1 | **The same cash and revenue vocabulary hides competing definitions.** business dashboard SpendingBreakdown, DossierDashboard, transaction-insights and financial-summary. | Same input yields net 500 in Analysis and 200 in assistant because one excludes an outflow transfer of 300. “Charges par catégorie TTC” in business PDF uses net ledger class-6 amounts. | Attach a canonical basis, date field, status set and excluded-currency/transfer flags to every metric. Retitle existing outputs and make drill-down reconcile exactly. |
| Medium 2 | **Payment deadline records can mislead about legal timeliness and total.** src/lib/payment-deadlines-export.ts · confirmedPayments/rowsForInvoice. Positive amounts and aggregate remaining repeat on each payment row, no cutoff on the payment date, and credit reduction omitted. | Invoice 1,200 with payments 100 and 200 emits two rows showing total 1,200 and paid 300 each. User summing columns sees 2,400 billed and 600 paid. First timely partial may show “Oui” even though final settlement was late. | Export invoice summary separately from chronological settlements, type/filter evidence, select an as-of date and define full vs per-installment timeliness. |
| Medium 3 | **Forecast anchor and current-bank fallback can misstate liquidity.** src/lib/cash-forecast.ts · buildCashForecast, treasury data.server · loadBankBalances. | Old 1,000 statement plus already-booked 300 outflow produces 1,000 forecast opening. Legacy zero closing treated as unknown instead of 0.00. | Prefer verified effective-dated bank balance, roll it forward with reconciled actual movements, distinguish 0 vs unknown and expose freshness plus account-level sources. |
| Medium 4 | **Supplier payable figures depend on denormalized OCR amounts.** src/lib/supplier-profiles.ts, SuiviClient supplierPaid/isSupplierPaid, SQL 108. | A receipt with 150 in amount_ttc and 120 in amount can show 30 apart, before considering supplier credit notes. A mutable paid marker can suppress a nonzero balance. | Derive from one confirmed receipt subtotal/TVA/TTC record and unique allocations/linked credit notes, with source/status verification. |
| Medium 5 | **Date fallbacks and inconsistent cutoff rules change cohorts.** src/lib/financial-period.server.ts, global-period.ts, invoices/page.tsx and bank import normalizeDate. | An invalid OCR date is placed at UTC today, potentially moving a prior-month amount into the wrong period. At a valid Casablanca/UTC boundary “today” differs by one day. | Validate ISO dates before persistence, keep unknown extraction dates unresolved, pass a canonical Casablanca as-of date, and use one half-open timestamp interval for timestamped events. |
| Medium 6 | **Assistant free text is not an authoritative numerical surface.** src/app/api/chat/route.ts · executeToolImplementation/POST streams model text after reading values. | The assistant can call both cash and receipt tools then describe a 100 recorded inflow and a matching 100 settlement as 200 despite overlap, contrary to prompt. Real occurrence **UNVERIFIED**. | Render authoritative numbers and source links from structured tool results. Check model text for unsupported claims and include as-of/coverage warnings. |
| Low 1 | **Counting granularity and zero thresholds are inconsistent.** SuiviClient AgingTable, transaction-insights, export generatePackage. | 0.01 remains in receivables and drops from aging; 0.00 transaction can be counted as fully allocated due to one-cent tolerance, distinct AC sources may include credit notes in a “purchases” count. | Name object/count unit, apply a written zero policy and enforce consistent canonical classifications. |
| Low 2 | **Category shares and formatting can fail intuitive equality.** src/lib/transaction-insights.ts, src/lib/utils.ts, generator helpers. | Three equal expense categories show 33% each and 99% summed. Simple display rounding cannot establish exact currency tie-out. | Keep exact fractions next to explicitly rounded display and use documented residual allocation only where totals must display 100%. |

### Source inventory for explicit rounding and floating-point arithmetic

The inventory lists source-line positions in the audited worktree. It is intentionally overinclusive for explicit rounding and includes non-money uses such as calendar days and pagination. The arithmetic index is lexical: operators in or assigned to a money-like name, with key paths manually followed in §§1–6. It can include timestamps/counters and miss poorly named, indirect or library arithmetic. PostgreSQL monetary column coercion, Intl/toLocaleString display, computed values embedded in provider responses and dependencies do not require an explicit call. Implicit rounding/complete transitive detection beyond these boundaries is **UNVERIFIED**. Function names are syntactic owners, and nested named helpers are represented as parent.child. Scan scope: non-test source TS/TSX/JS and Worker, numbered SQL at repository snapshot.

<details>
<summary>JavaScript/TypeScript — 142 explicit rounding calls across 101 source owners</summary>

| File | Function | Method and line |
|---|---|---|
| `src/app/(app)/clients/page.tsx` | `calcStats` | round L64, round L71 |
| `src/app/(app)/dashboard/page.tsx` | `OutstandingInvoices` | round L70 |
| `src/app/(app)/dashboard/page.tsx` | `getDashboardPeriods` | floor L117 |
| `src/app/(app)/dashboard/page.tsx` | `buildRevenueViews` | round L134 |
| `src/app/(app)/devis/nouveau/NewDevisForm.tsx` | `NewDevisForm.save.insertDevis` | round L302 |
| `src/app/(app)/export/page.tsx` | `ExportPage` | ceil L99 |
| `src/app/(app)/inbox/page.tsx` | `LedgerView.exportCSV` | toFixed L1674, toFixed L1676, toFixed L1677, toFixed L1678, toFixed L1679 |
| `src/app/(app)/inbox/page.tsx` | `LedgerView.exportFEC` | toFixed L1693 |
| `src/app/(app)/inbox/page.tsx` | `ReceiptCard` | ceil L2661, ceil L2669, ceil L2669 |
| `src/app/(app)/invoices/BulkInvoiceImportModal.tsx` | `BulkInvoiceImportModal` | toFixed L121 |
| `src/app/(app)/invoices/[id]/InvoiceActions.tsx` | `PartialPaymentModal` | round L56, round L150 |
| `src/app/(app)/invoices/[id]/edit/EditInvoiceForm.tsx` | `EditInvoiceForm.save` | round L128 |
| `src/app/(app)/invoices/avoir/new/NewAvoirForm.tsx` | `NewAvoirForm.save.insertAvoir` | round L222 |
| `src/app/(app)/invoices/new/NewInvoiceForm.tsx` | `NewInvoiceForm.save.insertInvoice` | round L317 |
| `src/app/(app)/rapprochement/ReconciliationSummary.tsx` | `DashboardReconciliation` | round L73 |
| `src/app/(app)/rapprochement/page.tsx` | `BankReconciliationPage` | round L73 |
| `src/app/(app)/settings/AbonnementTab.tsx` | `AbonnementTab` | ceil L98 |
| `src/app/(app)/settings/IntegrationsTab.tsx` | `fmtRelative` | floor L40, floor L43, floor L45 |
| `src/app/(app)/stocks/StockCountDrawer.tsx` | `StockCountDrawer.renderCell` | toFixed L78 |
| `src/app/(app)/stocks/actions.ts` | `(module)` | toFixed L8, toFixed L38 |
| `src/app/(app)/stocks/mouvements/page.tsx` | `StockMovementsPage` | ceil L61 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `daysFromNow` | round L63 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `PaymentProgress` | round L122 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `PaidModal` | toFixed L275 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `PaidModal.choosePaymentIntent` | toFixed L287 |
| `src/app/(app)/transactions/AllocateTransactionModal.tsx` | `AllocateTransactionModal.toggle` | toFixed L174 |
| `src/app/(app)/transactions/BankImportModal.tsx` | `fmtElapsed` | floor L81 |
| `src/app/(app)/transactions/BankImportModal.tsx` | `BankImportModal.updateElapsed` | floor L272 |
| `src/app/(app)/transactions/BankImportModal.tsx` | `BankImportModal` | toFixed L326, toFixed L341, ceil L905, toFixed L1263 |
| `src/app/(app)/tresorerie/CashFlowOverview.tsx` | `CashFlowOverview.renderCell` | round L76 |
| `src/app/(app)/tresorerie/TreasuryPlanning.tsx` | `TreasuryPlanning.renderCell` | round L57 |
| `src/app/(app)/tresorerie/flux-bancaires/page.tsx` | `loadCashFlows` | round L32 |
| `src/app/(app)/ventes/SalesOverview.tsx` | `ReceivedPayments` | ceil L126 |
| `src/app/(app)/ventes/page.tsx` | `metric` | round L26 |
| `src/app/(app)/ventes/page.tsx` | `summarizeBalances` | round L81, round L93 |
| `src/app/admin/ai-usage/page.tsx` | `AiUsagePage` | floor L20, toFixed L44, toFixed L47 |
| `src/app/api/auth/login/route.ts` | `POST` | ceil L143 |
| `src/app/api/chat/route.ts` | `executeToolImplementation` | floor L388 |
| `src/app/api/import/bank-statement/route.ts` | `extractPdfChunk` | ceil L295 |
| `src/app/api/import/bank-statement/route.ts` | `POST` | toFixed L481 |
| `src/app/api/import/preflight/route.ts` | `POST` | round L78, toFixed L81, ceil L94 |
| `src/app/api/payment-allocations/route.ts` | `POST` | toFixed L282 |
| `src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx` | `ExportClient` | ceil L58 |
| `src/app/comptable-pro/dossiers/page.tsx` | `daysSince` | floor L13 |
| `src/components/AppShell.tsx` | `AppShell` | ceil L214 |
| `src/components/NotificationsDock.tsx` | `relativeDate` | floor L17, floor L18, floor L19 |
| `src/components/SignupForm.tsx` | `SignupForm` | round L252 |
| `src/components/admin/AdminPage.tsx` | `AdminPagination` | ceil L13 |
| `src/lib/accounting-engine.ts` | `validateBalance` | toFixed L103, toFixed L103 |
| `src/lib/accounting-engine.ts` | `insertEntries` | round L131, round L132 |
| `src/lib/accounting-engine.ts` | `bookSalesInvoice` | round L215 |
| `src/lib/accounting-engine.ts` | `bookAvoirClient` | round L599 |
| `src/lib/accounting-streak.ts` | `calculateAccountingStreak` | ceil L71 |
| `src/lib/admin-packages.ts` | `newPackageQuote` | round L18 |
| `src/lib/ai-chat-cost.ts` | `estimateTokenCost` | round L37 |
| `src/lib/attention-center.ts` | `getAttentionItems` | ceil L100 |
| `src/lib/bank-reconciliation.server.ts` | `cents` | round L40 |
| `src/lib/cash-forecast.ts` | `buildCashForecast` | round L30, round L38 |
| `src/lib/chat-agent.ts` | `calculateAgentInvoiceAmounts` | round L58, round L59, round L60 |
| `src/lib/chat-business.server.ts` | `numericAmount` | round L135, round L136 |
| `src/lib/chat-business.server.ts` | `loadBusinessExport` | round L168, round L168 |
| `src/lib/chat-corrections.server.ts` | `inspectCorrection` | round L49, round L49 |
| `src/lib/chat-workflows.server.ts` | `reminderPreview` | round L89 |
| `src/lib/chat-workflows.server.ts` | `paymentPreview` | round L474, round L504 |
| `src/lib/chat-workflows.ts` | `invoicePreviewAmounts` | round L64, round L66, round L76 |
| `src/lib/chat-workflows.ts` | `reminderText` | round L93 |
| `src/lib/client-invoice-import.ts` | `finiteMoney` | round L42 |
| `src/lib/client-invoice-import.ts` | `normalizeClientInvoiceExtraction` | round L65, round L75 |
| `src/lib/customer-receivables.ts` | `cents` | round L85 |
| `src/lib/dashboard-deadlines.ts` | `differenceInCalendarDays` | round L48 |
| `src/lib/dashboard-invoice-balances.ts` | `summarizeInvoiceBalances` | round L47, round L63 |
| `src/lib/email-sync.ts` | `fetchGmailAttachments` | floor L133 |
| `src/lib/finance-chart.ts` | `buildFinanceChartData` | round L13 |
| `src/lib/financial-summary.ts` | `financialCents` | round L42 |
| `src/lib/financial-summary.ts` | `compareFinancialTotals` | round L64 |
| `src/lib/global-period.ts` | `periodForPreset` | floor L33 |
| `src/lib/invoice-correction.ts` | `cents` | round L3 |
| `src/lib/invoice-discounts.ts` | `money` | round L27 |
| `src/lib/manza.server.ts` | `createManzaInvoiceLink` | toFixed L163 |
| `src/lib/manza.ts` | `manzaCents` | round L20, round L21 |
| `src/lib/notifications/actions.ts` | `generateNotifications` | floor L170 |
| `src/lib/ocr-engine.ts` | `normalizeTvaRate` | round L70 |
| `src/lib/payment-deadlines-export.ts` | `dayDifference` | round L75 |
| `src/lib/pricing.ts` | `quantity` | floor L71 |
| `src/lib/pricing.ts` | `calculatePricing` | ceil L119, round L125 |
| `src/lib/purchase-booking.ts` | `money` | round L23 |
| `src/lib/rate-limit.ts` | `unavailableResult` | ceil L39 |
| `src/lib/rate-limit.ts` | `consumeRateLimit` | ceil L65 |
| `src/lib/rate-limit.ts` | `getRateLimitStatus` | floor L88, floor L96, floor L104 |
| `src/lib/rate-limit.ts` | `applyRateLimitHeaders` | floor L151 |
| `src/lib/stamp-duty.ts` | `roundMAD` | round L38 |
| `src/lib/stamp-duty.ts` | `paymentKey` | toFixed L68 |
| `src/lib/subscription-dates.ts` | `nextSubscriptionEnd` | floor L5 |
| `src/lib/supplier-profiles.ts` | `supplierDocumentBalance` | round L70, round L73 |
| `src/lib/transaction-insights.ts` | `buildTransactionInsights` | round L32, round L56 |
| `src/lib/transaction-review.ts` | `money` | round L35 |
| `src/lib/tva-invoice-aggregation.ts` | `paymentKey` | toFixed L88 |
| `src/lib/tva-invoice-aggregation.ts` | `roundBreakdownToTotal` | round L135, round L136 |
| `src/lib/workspace-calendar.ts` | `monthlyTotals` | round L50 |
| `src/lib/youcan.server.ts` | `readYouCan` | floor L178 |
| `src/lib/youcan.ts` | `money` | round L10 |

</details>

<details>
<summary>PostgreSQL — 10 additional explicit rounding calls</summary>

| Migration | Function, method and line |
|---|---|
| `supabase/migrations/086_runtime_security_hardening.sql` | `public.consume_rate_limit` floor L85 |
| `supabase/migrations/112_atomic_receipt_purchase_confirmation.sql` | `public.finalize_receipt_purchase_accounting_entries` round L119 |
| `supabase/migrations/134_chat_invoice_payments.sql` | `public.confirm_chat_invoice_payment` round L28, `public.confirm_chat_invoice_payment` round L51, `public.confirm_chat_invoice_payment` round L55 |
| `supabase/migrations/136_ai_chat_measurements.sql` | `public.ai_chat_measurement_report` round L69 |
| `supabase/migrations/140_manza_integration.sql` | `public.confirm_manza_invoice_payment` round L82, `public.confirm_manza_invoice_payment` round L84 |
| `supabase/migrations/144_stock_movements.sql` | `public.record_stock_movement` round L51 |
| `supabase/migrations/145_stock_losses_and_counts.sql` | `public.record_stock_movement` round L39 |

</details>

<details>
<summary>Monetary arithmetic candidates — 161 source owners indexed across 623 scanned files</summary>

| File | Function | TypeScript/JS source lines |
|---|---|---|
| `src/app/(app)/achats/fournisseurs/SupplierProfile.tsx` | `SupplierProfile` | 100, 102, 103, 104 |
| `src/app/(app)/analyse/InsightsPage.tsx` | `InsightsPage.load` | 53 |
| `src/app/(app)/archive/page.tsx` | `fmtAmt` | 61 |
| `src/app/(app)/chat/ChatInterface.tsx` | `ChatInterface.queueText` | 376 |
| `src/app/(app)/clients/ClientProfile.tsx` | `ClientProfile` | 79, 80, 83 |
| `src/app/(app)/clients/page.tsx` | `fmtCA` | 49 |
| `src/app/(app)/clients/page.tsx` | `calcStats` | 54, 71 |
| `src/app/(app)/comptes-bancaires/BankMovementChart.tsx` | `BankMovementChart` | 26, 27 |
| `src/app/(app)/dashboard/DashboardAssistantBox.tsx` | `DashboardAssistantBox.addFiles` | 102 |
| `src/app/(app)/dashboard/InvoiceBalanceCard.tsx` | `InvoiceBalanceCard.amount` | 25 |
| `src/app/(app)/dashboard/InvoiceDueChart.tsx` | `InvoiceDueChart.formatAmount` | 11 |
| `src/app/(app)/dashboard/InvoiceDueChart.tsx` | `InvoiceDueChart` | 21 |
| `src/app/(app)/dashboard/OverviewCardStack.tsx` | `OverviewCardStack` | 53, 54 |
| `src/app/(app)/dashboard/RevenueChart.tsx` | `formatMad` | 24 |
| `src/app/(app)/dashboard/RevenueChart.tsx` | `RevenueChart` | 37, 39 |
| `src/app/(app)/dashboard/page.tsx` | `OutstandingInvoices` | 70 |
| `src/app/(app)/dashboard/page.tsx` | `buildRevenueViews` | 134, 135, 136, 149 |
| `src/app/(app)/dashboard/page.tsx` | `SpendingBreakdown` | 258 |
| `src/app/(app)/devis/nouveau/NewDevisForm.tsx` | `fmt` | 54 |
| `src/app/(app)/devis/nouveau/NewDevisForm.tsx` | `NewDevisForm` | 244, 245, 246, 247 |
| `src/app/(app)/devis/nouveau/NewDevisForm.tsx` | `NewDevisForm.save` | 270, 273 |
| `src/app/(app)/devis/nouveau/NewDevisForm.tsx` | `NewDevisForm.save.insertDevis` | 302 |
| `src/app/(app)/export/page.tsx` | `ExportPage.generatePackage` | 282, 285, 306, 307, 335, 374, 408, 425, 427, 428, 450 |
| `src/app/(app)/export/page.tsx` | `ExportPage.generatePackage.add` | 391 |
| `src/app/(app)/inbox/page.tsx` | `InboxPage.confirmReceipt` | 740 |
| `src/app/(app)/inbox/page.tsx` | `InboxPage.saveReceiptEdits` | 840 |
| `src/app/(app)/inbox/page.tsx` | `SuppliersView` | 1434 |
| `src/app/(app)/inbox/page.tsx` | `LedgerView` | 1659, 1660, 1662 |
| `src/app/(app)/inbox/page.tsx` | `ReceiptCard` | 2642 |
| `src/app/(app)/invoices/[id]/InvoiceActions.tsx` | `fmt` | 42 |
| `src/app/(app)/invoices/[id]/InvoiceActions.tsx` | `PartialPaymentModal` | 56, 62 |
| `src/app/(app)/invoices/[id]/edit/EditInvoiceForm.tsx` | `fmt` | 24 |
| `src/app/(app)/invoices/[id]/edit/EditInvoiceForm.tsx` | `EditInvoiceForm` | 88, 89, 90 |
| `src/app/(app)/invoices/[id]/edit/EditInvoiceForm.tsx` | `EditInvoiceForm.save` | 115, 118, 128 |
| `src/app/(app)/invoices/[id]/page.tsx` | `fmt` | 14 |
| `src/app/(app)/invoices/[id]/page.tsx` | `InvoiceDetailPage` | 129 |
| `src/app/(app)/invoices/avoir/new/NewAvoirForm.tsx` | `fmt` | 56 |
| `src/app/(app)/invoices/avoir/new/NewAvoirForm.tsx` | `NewAvoirForm` | 159, 160, 162, 163, 164 |
| `src/app/(app)/invoices/avoir/new/NewAvoirForm.tsx` | `NewAvoirForm.save` | 190, 193 |
| `src/app/(app)/invoices/avoir/new/NewAvoirForm.tsx` | `NewAvoirForm.save.insertAvoir` | 222 |
| `src/app/(app)/invoices/new/NewInvoiceForm.tsx` | `fmt` | 66 |
| `src/app/(app)/invoices/new/NewInvoiceForm.tsx` | `NewInvoiceForm` | 249, 250, 251 |
| `src/app/(app)/invoices/new/NewInvoiceForm.tsx` | `NewInvoiceForm.save` | 286, 290 |
| `src/app/(app)/invoices/new/NewInvoiceForm.tsx` | `NewInvoiceForm.save.insertInvoice` | 317 |
| `src/app/(app)/invoices/page.tsx` | `fmt` | 38 |
| `src/app/(app)/rapprochement/ReconciliationSummary.tsx` | `DashboardReconciliation` | 73 |
| `src/app/(app)/rapprochement/page.tsx` | `BankReconciliationPage` | 73 |
| `src/app/(app)/settings/InvoiceItemsTab.tsx` | `money` | 42 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `fmt` | 49 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `PaymentProgress` | 118 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `PaidModal` | 269, 282 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `AgingTable` | 576, 622, 643 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `SuppliersSection.valueFor` | 874 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `SuppliersSection` | 937 |
| `src/app/(app)/suivi-paiements/SuiviClient.tsx` | `SuiviClient` | 1077, 1082 |
| `src/app/(app)/transactions/AllocateTransactionModal.tsx` | `AllocateTransactionModal` | 140, 141, 142, 143 |
| `src/app/(app)/transactions/AllocateTransactionModal.tsx` | `AllocateTransactionModal.toggle` | 171 |
| `src/app/(app)/transactions/BankImportModal.tsx` | `BankImportModal` | 584, 585, 1016, 1020, 1291, 1292, 1293 |
| `src/app/(app)/transactions/BankImportModal.tsx` | `BankImportModal.doImport` | 668, 669 |
| `src/app/(app)/transactions/avoirs-fournisseurs/new/NewAvoirFournisseurForm.tsx` | `fmt` | 46 |
| `src/app/(app)/transactions/avoirs-fournisseurs/new/NewAvoirFournisseurForm.tsx` | `NewAvoirFournisseurForm` | 80, 81 |
| `src/app/(app)/transactions/page.tsx` | `TransactionsPage.load` | 351 |
| `src/app/(app)/tresorerie/CashFlowOverview.tsx` | `CashFlowOverview` | 35, 36, 40, 44, 61 |
| `src/app/(app)/tresorerie/CashFlowOverview.tsx` | `CashFlowOverview.formatMoney` | 45 |
| `src/app/(app)/tresorerie/CashFlowOverview.tsx` | `CashFlowOverview.renderCell` | 76 |
| `src/app/(app)/tresorerie/TreasuryPlanning.tsx` | `formatMoney` | 18 |
| `src/app/(app)/tresorerie/TreasuryPlanning.tsx` | `TreasuryPlanning.renderCell` | 57 |
| `src/app/(app)/tresorerie/data.server.ts` | `loadRecentBankMovements` | 235, 236 |
| `src/app/(app)/tresorerie/flux-bancaires/page.tsx` | `loadCashFlows` | 32, 39, 41, 43 |
| `src/app/(app)/ventes/page.tsx` | `metric` | 26, 32 |
| `src/app/(app)/ventes/page.tsx` | `summarizeBalances` | 81, 93, 98, 99, 107, 109, 110, 116 |
| `src/app/admin/ai-usage/page.tsx` | `AiUsagePage` | 38 |
| `src/app/admin/comptes/[id]/page.tsx` | `AccountDetailPage` | 72 |
| `src/app/api/accounting/book/route.ts` | `POST` | 183, 320 |
| `src/app/api/chat/route.ts` | `POST` | 563, 574 |
| `src/app/api/email/inbound/route.ts` | `POST` | 140, 149 |
| `src/app/api/import/bank-statement/route.ts` | `extractPdfChunk` | 311 |
| `src/app/api/import/bank-statement/route.ts` | `extractPdfInChunks` | 328 |
| `src/app/api/import/bank-statement/route.ts` | `normalizeTxs` | 346 |
| `src/app/api/import/bank-statement/route.ts` | `POST` | 480 |
| `src/app/api/import/preflight/route.ts` | `POST` | 79, 80 |
| `src/app/api/invoice-payments/route.ts` | `POST` | 53, 59, 107, 109, 116 |
| `src/app/api/invoices/[id]/send-email/route.ts` | `fmtAmount` | 50 |
| `src/app/api/invoices/import/route.ts` | `POST` | 111 |
| `src/app/api/payment-allocations/auto-match/route.ts` | `POST` | 74, 77, 103, 132 |
| `src/app/api/payment-allocations/route.ts` | `candidateScore` | 39 |
| `src/app/api/payment-allocations/route.ts` | `GET` | 135, 137, 152, 190 |
| `src/app/comptable-pro/dossiers/[id]/dashboard/DossierDashboard.tsx` | `fmt` | 12 |
| `src/app/comptable-pro/dossiers/[id]/dashboard/DossierDashboard.tsx` | `DossierDashboard` | 73, 81, 82 |
| `src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx` | `ExportClient.fetchStats` | 106, 108, 109, 110 |
| `src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx` | `ExportClient.generatePackage` | 166, 169, 206, 209, 212, 213, 225, 226, 230 |
| `src/app/comptable-pro/dossiers/[id]/export/ExportClient.tsx` | `ExportClient` | 295 |
| `src/app/comptable-pro/dossiers/[id]/invoices/[invoiceId]/page.tsx` | `fmt` | 13 |
| `src/app/comptable-pro/dossiers/[id]/invoices/[invoiceId]/page.tsx` | `DossierInvoiceDetailPage` | 119 |
| `src/app/devis/[id]/page.tsx` | `fmt` | 24 |
| `src/app/tarifs/PricingPlans.tsx` | `PricingPlans` | 83, 84 |
| `src/components/EcrituresTable.tsx` | `EcrituresTable` | 46, 47 |
| `src/components/admin/AdminPage.tsx` | `AdminPagination` | 13 |
| `src/components/chat/WorkflowCard.tsx` | `InvoiceEmailWorkflowCard` | 174 |
| `src/components/chat/mention-editor.ts` | `setEditorCaret.locate` | 47 |
| `src/lib/accounting-engine.ts` | `validateBalance` | 100, 101, 102 |
| `src/lib/accounting-engine.ts` | `insertEntries` | 131, 132 |
| `src/lib/accounting-engine.ts` | `bookSalesInvoice` | 199, 215 |
| `src/lib/accounting-engine.ts` | `bookBankTransaction` | 517 |
| `src/lib/accounting-engine.ts` | `bookAvoirClient` | 588, 599 |
| `src/lib/ai-chat-cost.ts` | `estimateTokenCost` | 36, 37 |
| `src/lib/attention-center.ts` | `getAttentionItems` | 75 |
| `src/lib/bank-reconciliation.server.ts` | `cents` | 40 |
| `src/lib/bank-reconciliation.server.ts` | `loadBankReconciliationData` | 118 |
| `src/lib/bank-reconciliation.ts` | `reconcileBankMonth` | 58, 79 |
| `src/lib/bank-reconciliation.ts` | `formatReconciliationAmount` | 139 |
| `src/lib/bank-statement-chunks.ts` | `addTokenUsage` | 21, 22 |
| `src/lib/bank-workspace.ts` | `isTransactionAwaitingInvoice` | 39 |
| `src/lib/bank-workspace.ts` | `isIncomeAwaitingReconciliation` | 51 |
| `src/lib/cash-forecast.ts` | `buildCashForecast` | 30, 38, 48, 49, 50 |
| `src/lib/chat-agent.ts` | `calculateAgentInvoiceAmounts` | 53, 54, 55, 58, 60 |
| `src/lib/chat-business.server.ts` | `loadBusinessExport` | 169 |
| `src/lib/chat-corrections.server.ts` | `inspectCorrection` | 49 |
| `src/lib/chat-workflows.server.ts` | `reminderPreview` | 89 |
| `src/lib/chat-workflows.server.ts` | `paymentPreview` | 474, 504 |
| `src/lib/chat-workflows.ts` | `invoicePreviewAmounts` | 55, 64, 66, 68, 72, 73, 76 |
| `src/lib/chat-workflows.ts` | `reminderText` | 93 |
| `src/lib/client-invoice-import.ts` | `normalizeClientInvoiceExtraction` | 63, 64, 65, 75 |
| `src/lib/customer-receivables.ts` | `calculateCustomerReceivables` | 115, 121, 135, 149, 150, 155, 157, 160, 162, 163, 164, 166 |
| `src/lib/dashboard-invoice-balances.ts` | `summarizeInvoiceBalances` | 47, 50, 53, 57, 63, 65 |
| `src/lib/finance-chart.ts` | `buildFinanceChartData` | 50, 51, 52 |
| `src/lib/financial-period.server.ts` | `loadFinancialPeriod.movementRecords` | 75 |
| `src/lib/financial-period.server.ts` | `loadFinancialPeriod` | 79, 80 |
| `src/lib/financial-summary.ts` | `calculateFinancialTotals` | 56, 57 |
| `src/lib/financial-summary.ts` | `reconcileFinancialSources` | 73, 74, 75, 76 |
| `src/lib/inbound-email.ts` | `(module)` | 7 |
| `src/lib/invoice-controls.ts` | `evaluateInvoiceControls` | 136 |
| `src/lib/invoice-correction.ts` | `calculateInvoiceCorrection` | 28, 29, 33 |
| `src/lib/invoice-discounts.ts` | `computeInvoiceDiscount` | 42, 43, 45, 52 |
| `src/lib/notifications/actions.ts` | `generateNotifications` | 143, 145 |
| `src/lib/ocr-engine.ts` | `inferTvaRate` | 78, 81, 86 |
| `src/lib/ocr-engine.ts` | `computeAmountHt` | 94, 95 |
| `src/lib/ocr-engine.ts` | `computeTvaAmount` | 100, 102 |
| `src/lib/ocr-engine.ts` | `normalizeMainResponse` | 506, 515 |
| `src/lib/payment-deadlines-export.ts` | `rowsForInvoice` | 111 |
| `src/lib/payment-deadlines-export.ts` | `buildClientPaymentDeadlineRows` | 147 |
| `src/lib/payment-deadlines-export.ts` | `buildSupplierPaymentDeadlineRows` | 173 |
| `src/lib/pdf/generateInvoicePDF.ts` | `fmtAmt` | 27 |
| `src/lib/pdf/generateInvoicePDF.ts` | `generateInvoicePDF` | 311, 312, 324, 331, 335, 336, 347, 354, 361, 366, 376 |
| `src/lib/pricing.ts` | `calculatePricing` | 120, 123, 124, 125, 134 |
| `src/lib/purchase-booking.ts` | `computePurchaseAmounts` | 47, 49, 51, 52, 60, 68, 72, 73, 74, 81 |
| `src/lib/purchase-booking.ts` | `computePurchaseAmountsFromHt` | 95, 97, 98, 99 |
| `src/lib/signup-plans.ts` | `packagePrice` | 66 |
| `src/lib/stamp-duty.ts` | `calculateCashReceiptStampDuty` | 52 |
| `src/lib/supplier-profiles.ts` | `supplierSummaries` | 52 |
| `src/lib/supplier-profiles.ts` | `supplierDocumentBalance` | 70, 73 |
| `src/lib/tax.ts` | `taxIncludedInAmount` | 13 |
| `src/lib/transaction-insights.ts` | `buildTransactionInsights` | 32, 35, 41, 43, 45, 51, 52, 53, 56, 57 |
| `src/lib/transaction-review.ts` | `readExplicitVatEvidence` | 44 |
| `src/lib/transaction-review.ts` | `prorateVatEvidence` | 49, 52, 54 |
| `src/lib/tva-invoice-aggregation.ts` | `periodCollectionsByInvoice` | 106, 122 |
| `src/lib/tva-invoice-aggregation.ts` | `netInvoiceSubtotal` | 131 |
| `src/lib/tva-invoice-aggregation.ts` | `roundBreakdownToTotal` | 135, 137 |
| `src/lib/tva-invoice-aggregation.ts` | `aggregateInvoiceVat` | 176, 179, 182, 184, 187, 202, 203, 209 |
| `src/lib/tva-invoice-aggregation.ts` | `invoiceVatContributionsForPeriod` | 250 |
| `src/lib/workspace-calendar.ts` | `monthlyTotals` | 50 |

</details>

### Proposed canonical metric definitions for accountant approval

Share one row schema containing metric ID, currency, scope, issue/payment/posted/as-of date basis, status policy, rounding rule, result and source record IDs or an export snapshot ID. Every count requires an explicit unit. The following are proposals, not assertions of the current code or statutory requirements.

| Proposed figure | Definition |
|---|---|
| Gross billed HT | Sum finalized sales invoice pre-discount HT by issue date. Include currency and explicit treatment of legacy type, exclude quotes, drafts and cancelled. |
| Net billed HT | Gross billed HT less agreed on-invoice reductions and signed finalized credit-note net HT by credit date, with independent linked evidence. |
| Billed TVA / TVA on credit notes / net billed TVA | Sum signed stored validated invoice VAT by issue date, keep standard invoices and credit corrections as separate components. Net is difference. |
| Document gross HT / line base | Quantized base derived from quantity and unit price. Persist display and posted line totals from same decimal policy. |
| Commercial discount / settlement discount | Two separately stored, bounded decimal reductions. Specify allocation and tax treatment. |
| Taxable HT / line TVA / total TVA | Sum taxable line or rate buckets with accountant-chosen granularity. Persist exact amount and rate/treatment reason. |
| Document TTC | Sum of persisted net HT plus documented tax/levy components, with explicit rounding residual. Maintain negative/reversal sign in aggregates rather than ambiguous positive document magnitudes. |
| Ledger sales / charges / period net | Credit−debit on approved revenue accounts, debit−credit on approved expense accounts, their difference for a labeled ledger movement report. Define treatment of financial accounts and scope. |
| Cash recorded in / out / net | Confirmed movement evidence by effective date and original currency with signed direction. Report inbound, outbound and difference separately and publish the internal-transfer policy. |
| Transfer amounts and count | Sum matched transfer legs per currency with linked counterpart IDs, count movement legs and inter-account transfers as separate figures. |
| Customer cash received | Confirmed cash allocations only, by payment date. Link to bank movement if known and never add as a second inflow. |
| Customer credits / unapplied credits / refunds | Issued credit notes by credit issue date, applied and available separately. Confirmed disbursements or customer credit liability have their own events and dates. |
| Client balance / overdue balance / counts | Per invoice max(0, TTC−confirmed cash−valid credits), with a separate overpayment credit/liability. As-of versioned history, due<today for overdue and one count per invoice ID. |
| Due this week / due next week / due next seven days | Distinct half-open Monday-based buckets, and separately named rolling inclusive rule agreed by business. Include positive balance only and separate undated. |
| Draft/recurring/quote/purchase queue amount and count | Explicit statuses and type, per unique record, draft and incoming values displayed as operational pipeline, split by currency and maturity. |
| Supplier expense / paid / credit / remaining / overdue | Confirmed and audited payable per supplier receipt, original TTC, confirmed payments, allocated finalized credits, then as-of remaining and due date. Report exceptions and separate overpayments. |
| Aging buckets and progress | Positive residual grouped by stable third-party ID, signed safe amounts and exclusive age buckets. Show paydown via cash versus credit separately. |
| Bank opening / net rows / closing / statement residual | Per statement account/currency and commit version, opening plus verified signed distinct movement rows vs printed closing, expose explicit arithmetic residual and exceptions. |
| Reconciled bank postings/count | Per bank movement compare booked matching bank-side debit less credit, record residual, matched/unmatched/ambiguous status and individual counts. Keep separate from invoice allocation status. |
| Allocation match counts and ratios | Count movements full, partial, open or approved-no-invoice exactly once under exact eligibility and amount tolerances. Denominator and zero policy explicit. |
| Current bank balance / forecast opening and ending | Latest verified closing plus explicitly linked actual movements through as-of-date. Forecast adds only remaining schedules to dated start and reports first shortfall, freshness and source account. |
| Forecast inflow/outflow amounts, overdue plan count | Sum selected scheduled movements in horizon by direction and retain overdue pending items separately for reschedule review. |
| Category amounts and shares | Expense subtotal for canonical movement or GL basis, divided by the same period and currency total. Present basis and residual/rounding policy. |
| Journal debit / credit / net / row count | Posted lines only for named journal or account, exact centime sum, count row IDs. Count documents separately by typed unique source ID. |
| Trial balance / opening / closing | Opening balance plus each account’s movements gives closing. Show per-period debit, credit, and delta separately. Use a single result timestamp across UI/PDF/XLSX/CSV. |
| TVA payable / recoverable / carried forward | Separate from billed VAT. Use accountant-approved tax point, date/rate eligibility, evidence-backed collection/deduction/credit rules and prior carried positions. No estimated statutory label. |
| Payment deadlines and timeliness | One invoice-level maturity status from evidence-backed payments/credits as-of, separate per-installment facts and ratios. Slot delay by date and state which cutoffs to use. |
| Provider order count/total, paid and refunded | Use distinct provider IDs, net and gross order values independently by original currency, report payment and refund provider evidence separately. |
| Operational usage and prices | Define limit/used/remaining/reset by product period, count successful or attempted events explicitly, separate estimated AI cost and actual bill. Quote pricing needs monthly/annual tax basis and rounding metadata. |

### Questions to settle before trusting the numbers

1. Which signed-in and exported label is the book of record for a Moroccan accountant, and which metrics are operational snapshots only? Should “Chiffre d’affaires HT” mean gross issued billings, net billed HT, or CGNC class-7 realized amounts?
2. What default tax point applies to each company/dossier, and who signs off on current TVA rates, line versus rate bucket rounding, discounts, exemptions, credit recognition and invoice legal fields?
3. Should any amount tolerate a one-cent imbalance, overpayment or residual? How should cash refunds, unallocated credits, settlement against several invoices and duplicate requests be recorded?
4. Which historic invoice types/statuses and missing/invalid OCR fields can be migrated deterministically? Are old dossiers on legacy dossier_ecritures, ecritures_comptables or both?
5. Which dates determine revenue, payment deadline compliance, ledger close and movement reporting? Must all use Africa/Casablanca? What defines a week, cutoffs and backdated changes?
6. How should foreign currency amounts and JPY-like scale differences be displayed, and can foreign-currency sales or accounts be booked before FX policy exists?
7. Which bank fixtures, opening/closing data and error baselines will determine acceptable OCR, duplicate, missing-row and partial-import treatment?
8. Should period locking apply to draft edits, recurring drafts, imported transactions, reclassifications and metadata as well as posting and settlements? Who can reopen a period and how should restatements be shown?
9. What expected record volume and as-of guarantees are needed on reports? Which accountant-owned synthetic dataset should be the independent oracle across dashboard, journal, PDF, XLSX, CSV and assistant?
