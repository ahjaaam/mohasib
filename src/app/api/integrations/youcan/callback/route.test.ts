import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
import {NextRequest} from "next/server";
const m=vi.hoisted(()=>({scope:vi.fn(),connect:vi.fn(),tokens:vi.fn(),decode:vi.fn()}));
vi.mock("@/lib/youcan.server",()=>({youCanScope:m.scope,connectYouCan:m.connect}));
vi.mock("@/lib/youcan-api.server",()=>({youCanTokens:m.tokens}));
vi.mock("@/lib/email-oauth",()=>({decodeTokenPayload:m.decode,appOrigin:()=>"https://mohasib.example"}));
import {GET} from "./route";
function request(cookie="aes256gcm:protected"){return new NextRequest("https://mohasib.example/api/integrations/youcan/callback?state=nonce&code=private-code",{headers:{cookie:`mohasib_youcan_oauth=${cookie}`}});}
beforeEach(()=>{vi.clearAllMocks();m.decode.mockReturnValue({state:"nonce",actorId:"actor",dossierId:null,key:"company:business",at:Date.now()});m.scope.mockResolvedValue({actorId:"actor",key:"company:business",dossierId:null});m.tokens.mockResolvedValue({access_token:"private-access"});m.connect.mockResolvedValue("connection");});
afterEach(()=>vi.unstubAllEnvs());
describe("YouCan authorization callback",()=>{
 it("requires encrypted state, validates the logged-in actor and consumes the cookie",async()=>{
  const response=await GET(request());expect(response.headers.get("location")).toContain("success=youcan");expect(m.connect).toHaveBeenCalled();expect(response.headers.get("set-cookie")).toContain("mohasib_youcan_oauth=");expect(response.headers.get("location")).not.toContain("private");
 });
 it("rejects forged/plain and expired states without exchanging the code",async()=>{
  await GET(request("plain:forged"));expect(m.tokens).not.toHaveBeenCalled();m.decode.mockReturnValue({state:"nonce",at:Date.now()-700000});await GET(request());expect(m.tokens).not.toHaveBeenCalled();
 });
 it("rejects an actor change between connect and callback",async()=>{
  m.scope.mockResolvedValue({actorId:"another",key:"company:business"});const response=await GET(request());expect(m.tokens).not.toHaveBeenCalled();expect(response.headers.get("location")).toContain("youcan_failed");
 });
});
