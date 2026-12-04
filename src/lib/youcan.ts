import { createHmac, timingSafeEqual } from "node:crypto";
export const YOUCAN_SCOPES = ["view-store-info", "read-orders", "edit-rest-hooks"];
export const YOUCAN_EVENTS = ["order.created", "order.updated", "order.paid", "app.uninstalled"];
export class YouCanError extends Error { constructor(message: string, public status = 400) { super(message); } }
const text = (value: unknown, max = 200) => typeof value === "string" ? value.trim().slice(0, max) : "";
function money(value: unknown, optional = false) {
  if (optional && value == null) return null;
  const n = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 999999999) throw new YouCanError("Un montant YouCan est invalide. La synchronisation doit être vérifiée.", 502);
  return Math.round(n * 1_000_000) / 1_000_000;
}
function date(value: unknown) { const d = typeof value === "string" ? new Date(value) : null; if (!d || !Number.isFinite(d.getTime())) throw new YouCanError("Date YouCan invalide.", 502); return d.toISOString(); }
export function normalizeYouCanOrder(raw: any) {
  if (!raw || typeof raw !== "object" || !text(raw.id) || !/^[A-Za-z0-9_-]{1,100}$/.test(raw.id)) throw new YouCanError("Commande YouCan invalide.", 502);
  const currency = text(raw.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new YouCanError("Devise de commande YouCan inconnue.", 502);
  const customer = raw.customer?.data ?? raw.customer ?? {};
  const payment = raw.payment?.data ?? raw.payment ?? {};
  const shipping = raw.shipping?.data ?? raw.shipping ?? {};
  const status = text(raw.status_object?.slug || raw.status_new || "unknown").toLowerCase();
  const rawPaymentStatus = text(payment.status_object?.slug || payment.status_text || raw.payment_status_new || "unknown").toLowerCase();
  const paymentStatus = ["paid","unpaid","pending","partially_paid","refunded","partially_refunded","failed","voided","cancelled"].includes(rawPaymentStatus) ? rawPaymentStatus : "unknown";
  const shippingStatus = text(shipping.status_object?.slug || shipping.status_text || (typeof raw.shipping_status === "string" ? raw.shipping_status : "unknown")).toLowerCase();
  const variants = raw.variants?.data ?? raw.variants ?? [];
  if (!Array.isArray(variants) || variants.length > 1000) throw new YouCanError("Lignes de commande YouCan invalides.", 502);
  // Keep provider discount data without interpreting undocumented percentage/amount units.
  const discount = raw.discount?.data ?? raw.discount;
  return { provider_order_id: raw.id, reference: text(raw.ref) || raw.id, currency, total: money(raw.total), vat: money(raw.vat, true),
    order_status: status, payment_status: paymentStatus, shipping_status: shippingStatus,
    payment_method: text(payment.gateway_type_text) || null, refunded_by_platform: raw.is_refunded_by_platform === true,
    customer_id: text(customer.id) || null, customer_name: text([customer.first_name, customer.last_name].filter(Boolean).join(" ")) || text(customer.name) || null,
    customer_email: text(customer.email, 254) || null, customer_phone: text(customer.phone, 80) || null,
    shipping_amount: money(shipping.price, true),
    discount: discount && typeof discount === "object" ? { type: text(discount.type), value: typeof discount.value === "number" ? discount.value : text(discount.value, 50), amount: typeof discount.amount === "number" ? discount.amount : null } : null,
    coupon_code: text(raw.coupon?.code) || null,
    items: variants.map((line: any) => ({ name: text(line.variant?.product?.name || line.product?.name || line.name || line.variant?.name || "Article"), sku: text(line.variant?.sku || line.sku), quantity: Number.isFinite(Number(line.quantity)) ? Number(line.quantity) : null, unit_price: money(line.price, true) })),
    ordered_at: date(raw.created_at), provider_updated_at: date(raw.updated_at ?? raw.created_at),
  };
}
export function validYouCanSignature(raw: string, signature: string | null, secret: string) {
  if (!secret || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
export function youCanPagination(body: any, page: number) {
  const data = body?.data;
  const pagination = body?.meta?.pagination;
  if (!Array.isArray(data) || !pagination || !Number.isSafeInteger(pagination.total_pages) || !Number.isSafeInteger(pagination.current_page) || pagination.current_page !== page || pagination.total_pages < 0) throw new YouCanError("Pagination YouCan invalide ; l’import reste incomplet.", 502);
  if (data.length > 100 || (!data.length && page < pagination.total_pages)) throw new YouCanError("Page YouCan incomplète.", 502);
  return { data, next: page < pagination.total_pages ? page + 1 : null };
}
