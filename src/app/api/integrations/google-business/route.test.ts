import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  businessApi: vi.fn(),
  businessOwner: vi.fn(),
  businessStatus: vi.fn(),
  disconnectBusiness: vi.fn(),
  google: vi.fn(),
}));

vi.mock("@/lib/google-business.server", () => ({
  ...mocks,
  GoogleBusinessError: class extends Error {
    constructor(readonly status: number, message: string) {
      super(message);
    }
  },
}));

import { GoogleBusinessError } from "@/lib/google-business.server";
import { GET, POST } from "./route";

const url = "https://mohasib.test/api/integrations/google-business";
const id = "581d9069-f521-4143-b7e6-aaef4ae31fcf";

function post(body: Record<string, unknown>, connectionId?: string) {
  return POST(new Request(url, {
    method: "POST",
    headers: connectionId ? { "X-Google-Business-Connection": connectionId } : {},
    body: JSON.stringify(body),
  }));
}

describe("Google Business Profile requests", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.businessOwner.mockResolvedValue({ companyId: "workspace-1" });
    mocks.businessApi.mockResolvedValue(mocks.google);
  });

  it("preserves alternative phone numbers and patches only changed fields", async () => {
    mocks.google.mockResolvedValueOnce({ phoneNumbers: { primaryPhone: "+212 511 111 111", additionalPhones: ["+212 522 222 222"] } });
    mocks.google.mockResolvedValueOnce({ title: "Atlas", name: "locations/123" });
    const response = await post({
      action: "save-listing", location: "locations/123",
      fields: { title: " Atlas ", phone: "+212 533 333 333" },
    }, id);

    expect(response.status).toBe(200);
    expect(mocks.businessApi).toHaveBeenCalledWith("workspace-1", id);
    const [target, method, payload] = mocks.google.mock.calls[1];
    expect(target.href).toBe("https://mybusinessbusinessinformation.googleapis.com/v1/locations/123?updateMask=title%2CphoneNumbers");
    expect(method).toBe("PATCH");
    expect(payload).toEqual({
      title: "Atlas",
      phoneNumbers: { primaryPhone: "+212 533 333 333", additionalPhones: ["+212 522 222 222"] },
    });
  });

  it("binds review actions to the connection and the chosen review", async () => {
    const action = {
      action: "save-reply", account: "accounts/7", location: "locations/123", review: "review-1", comment: " Merci ! ",
    };
    expect((await post(action)).status).toBe(400);
    expect(mocks.businessApi).not.toHaveBeenCalled();

    mocks.google.mockResolvedValue({ comment: "Merci !" });
    expect((await post(action, id)).status).toBe(200);
    expect(mocks.google).toHaveBeenCalledWith(
      new URL("https://mybusiness.googleapis.com/v4/accounts/7/locations/123/reviews/review-1/reply"),
      "PUT",
      { comment: "Merci !" },
    );
  });

  it("rejects path segments and replies over Google’s byte limit before making API calls", async () => {
    const review = { action: "save-reply", account: "accounts/7", location: "locations/123" };
    expect((await post({ ...review, review: "../other", comment: "Merci" }, id)).status).toBe(400);
    expect((await post({ ...review, review: "review-1", comment: "é".repeat(2049) }, id)).status).toBe(400);
    expect(mocks.businessApi).not.toHaveBeenCalled();
  });

  it("requires workspace access before reading connection status", async () => {
    mocks.businessOwner.mockRejectedValue(new GoogleBusinessError(403, "Accès refusé."));
    expect((await GET(new Request(url))).status).toBe(403);
    expect(mocks.businessStatus).not.toHaveBeenCalled();
  });
});
