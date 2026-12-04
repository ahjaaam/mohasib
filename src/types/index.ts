import type { DocumentType } from "@/lib/document-classification";

export interface User {
  id: string;
  full_name: string | null;
  company: string | null;
  ice: string | null;
  rc: string | null;
  if_fiscal: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  created_at: string;
  updated_at: string;
}

export interface Client {
  billing_email?: string | null;
  invoice_payment_delay?: string | null;
  id: string;
  user_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  whatsapp?: string | null;
  address: string | null;
  city: string | null;
  postal_code?: string | null;
  country?: string | null;
  ice: string | null;
  if_number?: string | null;
  rc: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "cancelled" | "partiellement_payee";

export interface InvoiceItem {
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
}

export interface PartialPayment {
  date: string;
  montant: number;
  mode: string;
  note?: string;
}

export type InvoiceType = "facture" | "avoir_client" | "proforma" | "devis";
export type InvoiceVatTreatment = "out_of_scope" | "exempt_without_deduction" | "exempt_with_deduction" | "suspension";

export type DevisStatus = "brouillon" | "envoyé" | "accepté" | "refusé" | "expiré";

export interface Invoice {
  id: string;
  user_id: string;
  client_id: string | null;
  invoice_number: string;
  invoice_type?: InvoiceType;
  linked_invoice_id?: string | null;
  avoir_reason?: string | null;
  status: InvoiceStatus;
  issue_date: string;
  due_date: string | null;
  payment_method?: string | null;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  vat_treatment?: InvoiceVatTreatment | null;
  total: number;
  discount_type?: "remise_commerciale" | "rabais" | "reduction" | "ristourne" | "escompte" | null;
  discount_mode?: "percent" | "amount" | null;
  discount_value?: number;
  discount_amount?: number;
  currency: string;
  notes: string | null;
  items: InvoiceItem[];
  montant_paye?: number;
  reste_a_payer?: number | null;
  paiements?: PartialPayment[];
  whatsapp_sent_at?: string | null;
  whatsapp_sent_count?: number;
  // Devis-specific fields
  devis_status?: DevisStatus;
  devis_validity_days?: number | null;
  devis_expiry_date?: string | null;
  devis_accepted_at?: string | null;
  devis_refused_at?: string | null;
  devis_refused_reason?: string | null;
  devis_notes?: string | null;
  devis_conditions?: string | null;
  devis_objet?: string | null;
  converted_to_invoice_id?: string | null;
  created_at: string;
  updated_at: string;
  clients?: Pick<Client, "id" | "name" | "email" | "phone" | "billing_email">;
}

export interface AvoirFournisseur {
  id: string;
  user_id: string;
  dossier_id?: string | null;
  numero_interne: string;
  ref_fournisseur: string | null;
  fournisseur: string;
  date: string;
  montant_ht: number;
  tva_amount: number;
  tva_rate: number;
  total: number;
  motif: string | null;
  compte_comptable: string | null;
  adjustment_type: "commercial_reduction" | "purchase_return" | "invoice_correction" | "partial_cancellation" | "settlement_discount" | "other";
  original_purchase_account: string | null;
  linked_receipt_id: string | null;
  source_receipt_id: string | null;
  statut: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type ReceiptStatus = "pending" | "matched" | "ignored";
export type ReceiptDocumentArea = "purchase" | "supporting_document" | "unclassified";

export interface OcrData {
  email_provider?: string | null;
  ocr_section?: "purchases" | "expense_notes" | "unclassified";
  classification_confidence?: "high" | "medium" | "low";
  classification_reason?: string | null;
  classification_source?: "automatic" | "user";
  requested_section?: "purchases" | "expense_notes";
  date?: string | null;
  amount?: number | null;       // signed: negative = expense
  currency?: string | null;
  vendor?: string | null;
  vendor_name?: string | null;  // alias used by new prompt
  description?: string | null;
  category?: string | null;
  type?: "income" | "expense" | null;
  tax_amount?: number | null;
  tva_amount?: number | null;
  tva_rate?: number | null;
  payment_method?: string | null;
  receipt_number?: string | null;
  confidence?: number | null;
  compte?: string | null;
  due_date?: string | null;
  due_date_confidence?: string | null;
  is_supplier_invoice?: boolean | null;
  document_type?: DocumentType | null;
  montant_paye?: number | null;
  payment_status?: string | null;
  amount_ht?: number | null;
  amount_ttc?: number | null;
  discount_amount?: number | null;
  discount_type?: "none" | "remise_commerciale" | "rabais" | "reduction" | "ristourne" | "escompte" | null;
  commercial_discount_amount?: number | null;
  settlement_discount_amount?: number | null;
  invoice_number?: string | null;
  supplier_ice?: string | null;
  supplier_if?: string | null;
  supplier_rib?: string | null;
  supplier_iban?: string | null;
  credit_note_adjustment_type?: "commercial_reduction" | "purchase_return" | "invoice_correction" | "partial_cancellation" | "settlement_discount" | "other" | null;
  linked_purchase_receipt_id?: string | null;
}

export interface Receipt {
  id: string;
  user_id: string;
  dossier_id?: string | null;
  transaction_id: string | null;
  storage_path: string | null;
  file_name: string | null;
  email_message_id?: string | null;
  mime_type: string | null;
  status: ReceiptStatus;
  document_area: ReceiptDocumentArea;
  ocr_data: OcrData;
  created_at: string;
  updated_at: string;
  control_status?: "review" | "recorded" | "paid";
  approval_status?: "not_requested" | "pending" | "approved" | "rejected";
  approver_id?: string | null;
  approval_requested_by?: string | null;
  approval_requested_at?: string | null;
  approval_decided_at?: string | null;
  approval_note?: string | null;
  control_checks?: Array<{
    code: string;
    severity: "info" | "warning" | "critical";
    title: string;
    message: string;
    relatedReceiptId?: string;
  }>;
}

export type TransactionType = "income" | "expense";
export type TransactionSource = "manual" | "bank_import";
export type TransactionWorkflowStatus = "imported" | "matched" | "reviewed" | "posted";
export type TransactionVatStatus = "not_applicable" | "pending_evidence" | "eligible" | "rejected";

export interface Transaction {
  id: string;
  user_id: string;
  invoice_id: string | null;
  client_id: string | null;
  type: TransactionType;
  category: string | null;
  description: string;
  amount: number;
  currency: string;
  date: string;
  payment_method: string | null;
  reference: string | null;
  notes: string | null;
  source: TransactionSource;
  workflow_status: TransactionWorkflowStatus;
  invoice_not_required?: boolean;
  vat_status: TransactionVatStatus;
  counterpart_account?: string | null;
  review_reason?: string | null;
  vat_evidence_receipt_id?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  posted_by?: string | null;
  posted_at?: string | null;
  tax_rate?: number | null;
  tax_amount?: number | null;
  amount_ht?: number | null;
  bank_reference?: string | null;
  bank_statement_import_id?: string | null;
  bank_line?: { statement_id: string | null } | null;
  statement_lines?: { statement_id: string | null }[] | null;
  statement_account_key?: string | null;
  statement_balance_after?: number | null;
  fournisseur?: string | null;
  if_fournisseur?: string | null;
  ice_fournisseur?: string | null;
  compte_comptable?: string | null;
  created_at: string;
  updated_at: string;
  clients?: Pick<Client, "id" | "name">;
  invoices?: Pick<Invoice, "id" | "invoice_number">;
}
