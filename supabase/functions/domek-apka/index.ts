// Logowanie apki Domek na Androida bez hasła: zalogowany w przeglądarce członek Domku dostaje jednorazowy kod
// (hashed_token linku magicznego, nic nie jest wysyłane mailem). Apka wymienia go przez POST /auth/v1/verify
// na własną, osobną sesję, więc sesja w przeglądarce zostaje nietknięta.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const { data: u } = await sb.auth.getUser(token);
  const email = u.user?.email?.toLowerCase();
  if (!email) return json({ error: "Zaloguj się." }, 401);
  const { data: mem } = await sb.from("domek_members").select("email").eq("email", email).maybeSingle();
  if (!mem) return json({ error: "Brak dostępu." }, 403);
  const { data, error } = await sb.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) return json({ error: error?.message || "Nie udało się." }, 502);
  return json({ th: data.properties.hashed_token });
});
