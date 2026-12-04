import { NextResponse } from "next/server";
import { CalendarError, calendarOwner, readGoogleCalendarEvents } from "@/lib/google-calendar-deadlines.server";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const month = params.get("month");
  const endMonth = params.get("endMonth");
  const validMonth = /^(20\d{2}|19\d{2})-(0[1-9]|1[0-2])$/;
  const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));
  if (!month || !validMonth.test(month) || (endMonth !== null && (!validMonth.test(endMonth)
    || endMonth < month || monthIndex(endMonth) - monthIndex(month) > 23))) {
    return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
  }
  try {
    const userId = await calendarOwner();
    return NextResponse.json(await (endMonth ? readGoogleCalendarEvents(userId, month, endMonth) : readGoogleCalendarEvents(userId, month)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof CalendarError ? error.message : "Google Agenda est momentanément indisponible." },
      { status: error instanceof CalendarError ? error.status : 503 });
  }
}
