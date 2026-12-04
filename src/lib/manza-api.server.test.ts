import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {manzaRequest,manzaList} from "./manza-api.server";
const mock=vi.fn();beforeEach(()=>{mock.mockReset();vi.stubGlobal("fetch",mock);});afterEach(()=>vi.unstubAllGlobals());
describe("Manza API failure semantics",()=>{
 it("does not follow credential-bearing redirects and builds cursor URLs locally",async()=>{mock.mockResolvedValueOnce(Response.json({data:[{id:"a"}],has_more:true,next_cursor:"opaque cursor"})).mockResolvedValueOnce(Response.json({data:[{id:"b"}],has_more:false,next_cursor:null}));expect(await manzaList("https://ma.manza.dev","private","/accounts")).toHaveLength(2);expect(mock.mock.calls[1][0]).toContain("cursor=opaque%20cursor");expect(mock.mock.calls[0][1]).toMatchObject({redirect:"error",cache:"no-store"});});
 it("marks a lost creation response uncertain and performs no automatic retry",async()=>{mock.mockRejectedValue(new Error("network"));await expect(manzaRequest("https://ma.manza.dev","private","/payment_links",{amount:"100.00"})).rejects.toMatchObject({uncertain:true});expect(mock).toHaveBeenCalledTimes(1);});
 it("treats explicit permission rejection separately and never returns the raw error",async()=>{mock.mockResolvedValue(new Response('{"error":"secret"}',{status:403}));await expect(manzaRequest("https://ma.manza.dev","private","/payment_links",{})).rejects.toMatchObject({status:403,uncertain:false});});
 it("fails incomplete pagination rather than concluding that no link exists",async()=>{mock.mockResolvedValue(Response.json({data:[],has_more:true,next_cursor:null}));await expect(manzaList("https://ma.manza.dev","key","/payment_links")).rejects.toThrow("Pagination");});
});
