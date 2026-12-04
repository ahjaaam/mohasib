import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { getUserAccessProfile } from "@/lib/team";
import { checkRateLimit, getClientIp, tooManyRequests } from "@/lib/rate-limit";
import { loadBusinessExport } from "@/lib/chat-business.server";
import { recordId, csvFile, exportFilters } from "@/lib/chat-business";
import { contentDisposition } from "@/lib/content-disposition";

export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const db=await createClient(),{data:{user}}=await db.auth.getUser();
  if(!user)return Response.json({error:"Connectez-vous pour télécharger cet export."},{status:401});
  const rate=await checkRateLimit(getClientIp(request),"chat-business-export",{maxAttempts:10,windowMs:60000,blockMs:60000});
  if(!rate.allowed)return tooManyRequests(rate,10,"Trop d’exports. Réessayez dans une minute.");
  const params=Object.fromEntries(request.nextUrl.searchParams),requestedDossier=params.dossier_id??null;
  delete params.dossier_id;
  const validated=exportFilters.safeParse(params);
  if(!validated.success || (requestedDossier&&!recordId.safeParse(requestedDossier).success))return Response.json({error:"Paramètres d’export invalides."},{status:400});
  const ownerId=await resolveAccountOwnerId(user.id),admin=createAdminClient();
  const access=await getUserAccessProfile(user.id);
  if(access.roleName==="client_portal") {
    const membership=await admin.from("user_memberships").select("dossier_id").eq("user_id",user.id).eq("role_name","client_portal").eq("status","active").maybeSingle();
    if(!requestedDossier||membership.error||membership.data?.dossier_id!==requestedDossier)return Response.json({error:"Accès refusé à cet espace."},{status:403});
  }
  if(requestedDossier){
    const dossier=await admin.from("dossiers").select("id").eq("id",requestedDossier).eq("fiduciaire_user_id",ownerId).maybeSingle();
    if(dossier.error||!dossier.data)return Response.json({error:"Dossier inaccessible."},{status:403});
  }
  const company=await admin.from("companies").select("id").eq("user_id",ownerId).maybeSingle();
  if(company.error||!company.data)return Response.json({error:"Entreprise inaccessible."},{status:403});
  try {
    const data=await loadBusinessExport(validated.data,{actorId:user.id,ownerId,companyId:company.data.id,dossierId:requestedDossier});
    const filename=`Mohasib_${data.filters.kind}_${data.filters.date_from}_${data.filters.date_to}.${data.filters.format}`;
    const headers={"Content-Disposition":contentDisposition("attachment",filename),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
    if(data.filters.format==="csv")return new Response(csvFile(data.headers,data.rows),{headers:{...headers,"Content-Type":"text/csv; charset=utf-8"}});
    const XLSX=await import("xlsx"),book=XLSX.utils.book_new();
    // aoa_to_sheet stores business strings as strings, never formulas.
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([data.headers,...data.rows]),"Données");
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([["Période",data.filters.date_from,data.filters.date_to],["Définition",data.definition],["Généré le",new Date().toISOString()]]),"Informations");
    const bytes=XLSX.write(book,{type:"buffer",bookType:"xlsx"});
    return new Response(new Uint8Array(bytes),{headers:{...headers,"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}});
  }catch(error){
    // Library/DB errors are not returned to the browser.
    const message=error instanceof Error && !/supabase|postgres|schema|column|relation|fetch|jwt/i.test(error.message)?error.message:"Cet export est momentanément indisponible.";
    return Response.json({error:message},{status:400,headers:{"Cache-Control":"private, no-store"}});
  }
}
