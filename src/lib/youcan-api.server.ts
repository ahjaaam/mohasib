import "server-only";
import { YouCanError } from "./youcan";
const API = "https://api.youcan.shop";
export async function youCanRequest(path: string, token: string, body?: Record<string, unknown>) {
  // Fixed provider host: never follow provider pagination links or redirects with credentials.
  if (!path.startsWith("/") || path.startsWith("//")) throw new YouCanError("Requête YouCan invalide.");
  let response: Response;
  try { response = await fetch(`${API}${path}`, { method: body ? "POST" : "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000), headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
  catch { throw new YouCanError("YouCan est momentanément injoignable. Réessayez la synchronisation.", 503); }
  if (!response.ok) throw new YouCanError(response.status === 401 ? "La connexion YouCan doit être renouvelée." : response.status === 403 ? "Les permissions YouCan sont insuffisantes. Reconnectez la boutique." : response.status === 429 ? "YouCan limite les appels. Réessayez dans quelques instants." : "YouCan n’a pas pu fournir les données.", response.status === 401 || response.status === 403 ? response.status : 503);
  return response.json();
}
export async function youCanTokens(params: Record<string, string>) {
  const clientId = process.env.YOUCAN_CLIENT_ID, clientSecret = process.env.YOUCAN_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new YouCanError("La connexion YouCan n’est pas encore configurée dans Mohasib.", 503);
  let response: Response;
  try { response = await fetch(`${API}/oauth/token`, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000), headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }) }); }
  catch { throw new YouCanError("La connexion YouCan est momentanément indisponible.", 503); }
  if (!response.ok) throw new YouCanError("YouCan n’a pas autorisé la connexion. Reconnectez la boutique.", 401);
  const data = await response.json();
  if (typeof data.access_token !== "string" || !data.access_token || !Number.isFinite(Number(data.expires_in)) || Number(data.expires_in) <= 0) throw new YouCanError("Réponse de connexion YouCan invalide.", 502);
  return { access_token: data.access_token, refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : null, expires_at: Date.now() + Number(data.expires_in) * 1000 };
}
