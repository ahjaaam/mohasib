export function nextMonthlyBillingDate(after: string, billingDay: number, lastRun?: string | null) {
  const [year, month, day] = after.split("-").map(Number);

  function dateInMonth(monthIndex: number) {
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, monthIndex, Math.min(billingDay, lastDay)));
  }

  const current = dateInMonth(month - 1);
  return (current.getUTCDate() > day && lastRun?.slice(0, 7) !== after.slice(0, 7) ? current : dateInMonth(month)).toISOString().slice(0, 10);
}
