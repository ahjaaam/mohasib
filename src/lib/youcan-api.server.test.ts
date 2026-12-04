import { beforeEach,afterEach,describe,it,expect,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { youCanRequest,youCanTokens } from "./youcan-api.server";
const fetchMock=vi.fn();
beforeEach(()=>{vi.stubGlobal("fetch",fetchMock);vi.stubEnv("YOUCAN_CLIENT_ID","client");vi.stubEnv("YOUCAN_CLIENT_SECRET","secret");fetchMock.mockReset();});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("YouCan fixed-host HTTP client",()=>{
 it("sends credentials only to the provider and refuses redirects",async()=>{fetchMock.mockResolvedValue(Response.json({data:[]}));await youCanRequest("/orders?page=2","private-token");expect(fetchMock).toHaveBeenCalledWith("https://api.youcan.shop/orders?page=2",expect.objectContaining({redirect:"error",cache:"no-store",headers:expect.objectContaining({Authorization:"Bearer private-token"})}));await expect(youCanRequest("//evil.example","token")).rejects.toThrow();});
 it("exchanges and refreshes tokens using form encoding",async()=>{fetchMock.mockResolvedValue(Response.json({access_token:"access",refresh_token:"refresh",expires_in:3600}));const token=await youCanTokens({grant_type:"authorization_code",code:"code",redirect_uri:"https://mohasib.example/callback"});expect(token.access_token).toBe("access");const params=fetchMock.mock.calls[0][1].body as URLSearchParams;expect(params.get("client_secret")).toBe("secret");expect(params.get("grant_type")).toBe("authorization_code");});
 it("never exposes raw provider errors or secrets",async()=>{fetchMock.mockResolvedValue(new Response('{"error":"private-token"}',{status:401}));await expect(youCanRequest("/orders","token")).rejects.toThrow("renouvelée");});
});
