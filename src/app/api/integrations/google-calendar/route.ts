import { NextResponse } from "next/server";
import { CalendarError, calendarOwner, calendarStatus, disconnectCalendar, syncCalendar } from "@/lib/google-calendar-deadlines.server";

export const maxDuration = 60;

function errorResponse(error: unknown) {
  if (error instanceof CalendarError) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: "Google Agenda est momentanément indisponible." }, { status: 503 });
}

export async function GET() {
  try {
    return NextResponse.json(await calendarStatus(await calendarOwner()), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

async function changeConnection(request: Request, disconnect: boolean) {
  if (request.headers.get("X-Mohasib-Action") !== "google-calendar") {
    return NextResponse.json({ error: "Requête non autorisée." }, { status: 403 });
  }
  try {
    const userId = await calendarOwner(disconnect);
    await (disconnect ? disconnectCalendar(userId) : syncCalendar(userId));
    return NextResponse.json(await calendarStatus(userId));
  } catch (error) {
    return errorResponse(error);
  }
}

export function POST(request: Request) {
  return changeConnection(request, false);
}

export function DELETE(request: Request) {
  return changeConnection(request, true);
}
