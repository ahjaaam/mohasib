import { z } from "zod";
import {
  businessApi, businessOwner, businessStatus, disconnectBusiness, GoogleBusinessError,
} from "@/lib/google-business.server";
import {
  GOOGLE_BUSINESS_REPLY_BYTES, type GoogleBusinessAccount, type GoogleBusinessLocation,
  type GoogleBusinessReviewReply, type GoogleBusinessReviews,
} from "../../../../lib/google-business";

const ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1/";
const LOCATIONS = "https://mybusinessbusinessinformation.googleapis.com/v1/";
const REVIEWS = "https://mybusiness.googleapis.com/v4/";
const READ_MASK = "name,title,storefrontAddress,phoneNumbers,websiteUri,profile";

const account = z.string().regex(/^accounts\/[0-9]+$/);
const location = z.string().regex(/^locations\/[0-9]+$/);
const review = z.string().regex(/^[A-Za-z0-9_-]{1,512}$/);
const pageToken = z.string().min(1).max(4096).optional();
const website = z.union([z.literal(""), z.url({ protocol: /^https?$/ })]);
const fields = z.strictObject({
  title: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(1).max(80).optional(),
  website: website.optional(),
  description: z.string().trim().max(750).optional(),
}).refine(values => Object.keys(values).length > 0);
const query = z.discriminatedUnion("view", [
  z.object({ view: z.literal("accounts"), pageToken }),
  z.object({ view: z.literal("locations"), account, pageToken }),
  z.object({ view: z.literal("reviews"), account, location, pageToken }),
]);
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save-listing"), location, fields }),
  z.object({
    action: z.literal("save-reply"), account, location, review,
    comment: z.string().trim().min(1).refine(value => Buffer.byteLength(value) <= GOOGLE_BUSINESS_REPLY_BYTES),
  }),
  z.object({ action: z.literal("delete-reply"), account, location, review }),
]);

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function errorResponse(error: unknown) {
  if (error instanceof GoogleBusinessError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return json({ error: "Vérifiez les informations saisies et réessayez." }, 400);
  }
  return json({ error: "Google Business Profile est temporairement indisponible." }, 502);
}

function connectionId(request: Request) {
  // A custom header requires a same-origin fetch or CORS preflight, and ties each action to the visible connection.
  const id = z.uuid().safeParse(request.headers.get("X-Google-Business-Connection"));
  if (!id.success) throw new GoogleBusinessError(400, "La connexion Google est manquante.");
  return id.data;
}

export async function GET(request: Request) {
  try {
    const { companyId } = await businessOwner();
    const params = new URL(request.url).searchParams;
    if (!params.has("view")) return json(await businessStatus(companyId));

    const input = query.parse(Object.fromEntries(params));
    const google = await businessApi(companyId, connectionId(request));
    if (input.view === "accounts") {
      const url = new URL("accounts", ACCOUNTS);
      if (input.pageToken) url.searchParams.set("pageToken", input.pageToken);
      return json(await google<{ accounts?: GoogleBusinessAccount[]; nextPageToken?: string }>(url));
    }

    if (input.view === "locations") {
      const url = new URL(`${input.account}/locations`, LOCATIONS);
      url.searchParams.set("readMask", READ_MASK);
      url.searchParams.set("pageSize", "50");
      if (input.pageToken) url.searchParams.set("pageToken", input.pageToken);
      return json(await google<{ locations?: GoogleBusinessLocation[]; nextPageToken?: string }>(url));
    }

    const url = new URL(`${input.account}/${input.location}/reviews`, REVIEWS);
    url.searchParams.set("orderBy", "updateTime desc");
    if (input.pageToken) url.searchParams.set("pageToken", input.pageToken);
    return json(await google<GoogleBusinessReviews>(url));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { companyId } = await businessOwner();
    const id = connectionId(request);
    const input = action.parse(await request.json());
    const google = await businessApi(companyId, id);

    if (input.action === "save-listing") {
      const url = new URL(input.location, LOCATIONS);
      const { title, phone, website, description } = input.fields;
      const updated: Omit<Partial<GoogleBusinessLocation>, "name"> = {};
      if (title !== undefined) updated.title = title;
      if (website !== undefined) updated.websiteUri = website;
      if (description !== undefined) updated.profile = { description };
      if (phone !== undefined) {
        url.searchParams.set("readMask", "phoneNumbers");
        const current = await google<GoogleBusinessLocation>(url);
        updated.phoneNumbers = { primaryPhone: phone, additionalPhones: current.phoneNumbers?.additionalPhones ?? [] };
        url.searchParams.delete("readMask");
      }
      url.searchParams.set("updateMask", Object.keys(updated).join(","));
      return json(await google<GoogleBusinessLocation>(url, "PATCH", updated));
    }

    const url = new URL(`${input.account}/${input.location}/reviews/${input.review}/reply`, REVIEWS);
    if (input.action === "delete-reply") {
      await google<void>(url, "DELETE");
      return json({ ok: true });
    }
    return json(await google<GoogleBusinessReviewReply>(url, "PUT", { comment: input.comment }));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { companyId } = await businessOwner(true);
    return json(await disconnectBusiness(companyId, connectionId(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
