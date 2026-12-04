import { PDFDocument, PageSizes, StandardFonts, type PDFFont } from "pdf-lib";
import { z } from "zod";
import { isFinancialDate } from "../finance/period";

const centimes = z.number().int().nonnegative().max(999_999_999_999);
const positiveCentimes = centimes.min(1);
const hours = z.number().int().nonnegative().max(74_400);
const item = z.object({ label: z.string().trim().min(1).max(120), amountCentimes: positiveCentimes });

function total(items: readonly { amountCentimes: number }[]) {
  return items.reduce((sum, item) => sum + item.amountCentimes, 0);
}

export const workspacePayslipAmountsSchema = z.object({
  baseCentimes: centimes,
  normalHoursHundredths: hours,
  paidDaysHundredths: z.number().int().nonnegative().max(3100),
  overtime: z.array(z.object({
    hoursHundredths: hours.min(1),
    premiumBps: z.number().int().nonnegative().max(100_000),
    amountCentimes: positiveCentimes,
  })).max(20),
  earnings: z.array(item).max(20),
  benefits: z.array(item).max(20),
  deductions: z.array(item).max(20),
  confirmedGrossCentimes: centimes,
  confirmedNetCentimes: centimes,
  issuedOn: z.string().refine(isFinancialDate),
}).superRefine((value, context) => {
  const benefits = total(value.benefits);
  const gross = value.baseCentimes + total(value.overtime) + total(value.earnings) + benefits;
  if (gross !== value.confirmedGrossCentimes) {
    context.addIssue({ code: "custom", path: ["confirmedGrossCentimes"],
      message: "Le brut confirmé doit correspondre à la somme du salaire de base, des gains et des avantages en nature." });
  }
  if (gross - total(value.deductions) - benefits !== value.confirmedNetCentimes) {
    context.addIssue({ code: "custom", path: ["confirmedNetCentimes"],
      message: "Le net confirmé doit correspondre au brut diminué des retenues et des avantages en nature." });
  }
});

export type WorkspacePayslipAmounts = z.infer<typeof workspacePayslipAmountsSchema>;

type WorkspacePayslip = {
  employer: { name: string; address: string; cnss: string };
  employee: { name: string; position: string; cnss: string; hiredOn: string };
  month: string;
  amounts: WorkspacePayslipAmounts;
};

export class WorkspacePayslipTextError extends Error {}

function pdfText(value: string, field: string, font: PDFFont) {
  const text = value.normalize("NFC").replace(/\s+/gu, " ").trim();
  const supported = new Set(font.getCharacterSet());
  if (Array.from(text).some(character => !supported.has(character.codePointAt(0)!))) {
    throw new WorkspacePayslipTextError(`Le champ « ${field} » contient des caractères que le PDF ne peut pas reproduire.`);
  }
  return text;
}

function wrapText(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = start + 1;
    while (end < text.length && font.widthOfTextAtSize(text.slice(start, end + 1), size) <= width) end++;
    if (end < text.length) {
      const space = text.lastIndexOf(" ", end);
      if (space > start) end = space;
    }
    lines.push(text.slice(start, end));
    start = end + (text[end] === " " ? 1 : 0);
  }
  return lines;
}

const decimal = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthFormat = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "short", timeZone: "UTC" });

function quantity(hundredths: number) {
  return decimal.format(hundredths / 100).replace(/\s/gu, " ");
}

function date(iso: string) {
  return dateFormat.format(new Date(`${iso}T00:00:00Z`));
}

const [pageWidth, pageHeight] = PageSizes.A4;
const margin = 42;
const rowHeight = 16;
const fontSize = 10;

export async function renderWorkspacePayslip({ employer, employee, month, amounts }: WorkspacePayslip) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const period = monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  const employeeName = pdfText(employee.name, "nom du salarié", regular);
  const issueDate = new Date(`${amounts.issuedOn}T00:00:00Z`);
  pdf.setTitle("Bulletin de paie");
  pdf.setCreator("Mohasib");
  pdf.setProducer("Mohasib");
  pdf.setCreationDate(issueDate);
  pdf.setModificationDate(issueDate);

  let page = pdf.addPage(PageSizes.A4);
  let y = pageHeight - margin;

  function pageHeading() {
    page.drawText("Bulletin de paie", { x: margin, y, size: 18, font: bold });
    y -= 22;
    for (const line of wrapText(`${period}  |  ${employeeName}`, regular, fontSize, pageWidth - 2 * margin)) {
      page.drawText(line, { x: margin, y, size: fontSize, font: regular });
      y -= rowHeight;
    }
    y -= 7;
  }

  function ensureSpace(height: number) {
    if (y - height >= margin) return;
    page = pdf.addPage(PageSizes.A4);
    y = pageHeight - margin;
    pageHeading();
  }

  function row(text: string, value?: string, font = regular) {
    const valueWidth = value ? font.widthOfTextAtSize(value, fontSize) : 0;
    const width = pageWidth - 2 * margin - (valueWidth ? valueWidth + 18 : 0);
    const lines = wrapText(text, font, fontSize, width);
    ensureSpace(Math.min(lines.length, 3) * rowHeight);
    for (const [index, line] of lines.entries()) {
      ensureSpace(rowHeight);
      page.drawText(line, { x: margin, y, size: fontSize, font });
      if (value && index === 0) page.drawText(value, { x: pageWidth - margin - valueWidth, y, size: fontSize, font });
      y -= rowHeight;
    }
  }

  function section(title: string) {
    ensureSpace(rowHeight * 4);
    y -= 8;
    row(title, undefined, bold);
  }

  function detail(label: string, value: string) {
    row(`${label} : ${pdfText(value, label, regular)}`);
  }

  function amount(label: string, centimes: number, font = regular) {
    row(label, `${quantity(centimes)} MAD`, font);
  }

  function items(title: string, entries: WorkspacePayslipAmounts["earnings"]) {
    if (entries.length === 0) return;
    section(title);
    for (const item of entries) amount(pdfText(item.label, title, regular), item.amountCentimes);
  }

  pageHeading();
  section("Employeur");
  detail("Nom ou raison sociale", employer.name);
  detail("Adresse du siège ou de l’établissement", employer.address);
  detail("Affiliation CNSS", employer.cnss);

  section("Salarié");
  detail("Immatriculation CNSS", employee.cnss);
  detail("Catégorie professionnelle", employee.position);
  detail("Date d’embauche", date(employee.hiredOn));
  detail("Date de délivrance", date(amounts.issuedOn));

  section("Temps de travail rémunéré");
  row("Jours payés", quantity(amounts.paidDaysHundredths));
  row("Heures au taux normal", quantity(amounts.normalHoursHundredths));
  const paidHours = amounts.overtime.reduce((sum, line) => sum + line.hoursHundredths, amounts.normalHoursHundredths);
  row("Total des heures payées", quantity(paidHours));

  section("Rémunération brute");
  amount("Salaire de base payé", amounts.baseCentimes);
  for (const line of amounts.overtime) {
    amount(`Heures supplémentaires (${quantity(line.hoursHundredths)} h, majoration ${quantity(line.premiumBps)} %)`, line.amountCentimes);
  }
  items("Primes et autres gains", amounts.earnings);
  items("Avantages en nature", amounts.benefits);
  amount("Salaire brut", amounts.confirmedGrossCentimes, bold);

  items("Retenues salariales", amounts.deductions);
  ensureSpace(rowHeight * 4);
  amount("Total des retenues", total(amounts.deductions));
  if (amounts.benefits.length) amount("Avantages en nature déduits du versement", total(amounts.benefits));
  y -= 4;
  page.drawLine({ start: { x: margin, y: y + 10 }, end: { x: pageWidth - margin, y: y + 10 }, thickness: 0.5 });
  amount("Net à payer", amounts.confirmedNetCentimes, bold);

  const pages = pdf.getPages();
  for (const [index, sheet] of pages.entries()) {
    const label = `${index + 1} / ${pages.length}`;
    sheet.drawText(label, { x: pageWidth - margin - regular.widthOfTextAtSize(label, 8), y: 25, size: 8, font: regular });
  }
  return pdf.save();
}
