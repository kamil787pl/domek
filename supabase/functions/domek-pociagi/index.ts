// Odjazdy pociągów ze stacji Sulęcinek z API PLK (pdp-api.plk-sa.pl). Klucz API leży w tabeli domek_config (k='plk_key'),
// dostępnej tylko dla service role, więc nigdy nie trafia do przeglądarki. Tylko dla zalogowanych członków Domku.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const API = "https://pdp-api.plk-sa.pl/api/v1";
const STATION = 30262; // Sulęcinek
const TOWARD_POZNAN = "Środa Wielkopolska"; // next stop when heading to Poznań; otherwise the train heads to Jarocin
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

let key = "";
async function plk(path: string) {
  if (!key) { const { data } = await sb.from("domek_config").select("v").eq("k", "plk_key").maybeSingle(); key = data?.v ?? ""; }
  const r = await fetch(API + path, { headers: { "X-API-Key": key }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`PLK ${r.status}`);
  return r.json();
}
// "YYYY-MM-DDTHH:MM:SS" in Warsaw time; PLK gives station-local times without offset, so plain string compare works
const warsaw = (d = new Date()) => d.toLocaleString("sv-SE", { timeZone: "Europe/Warsaw" }).replace(" ", "T");
const addDays = (day: string, n: number) => new Date(Date.parse(day + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

type Dep = { id: string; t: string; num: string; cat: string; name?: string; from: string; to: string; dir: "poznan" | "jarocin"; peron?: string; delay?: number; cancelled?: boolean };
// Basic key: 100 calls/hour, 1000/day. Timetable once per day per instance, live delays at most every 90 s.
// shortcut: cache is per edge instance, fine for two users; move it to a table if the app gets many users.
let plan: { day: string; deps: Dep[] } | null = null;
let live: { at: number; body: string } | null = null;

async function loadPlan(day: string) {
  // fullRoute gives the first and last station, i.e. where the train comes from and goes to
  const d = await plk(`/schedules?stations=${STATION}&fullRoute=true&dateFrom=${day}&dateTo=${addDays(day, 1)}`);
  const name = (id: number) => d.dictionaries?.stations?.[id]?.name ?? "?";
  const deps: Dep[] = [];
  for (const r of d.routes ?? []) {
    const st = r.stations; const i = st.findIndex((s: { stationId: number }) => s.stationId === STATION); const me = st[i];
    // shortcut: trains that started yesterday and reach us after midnight are missed (dateFrom=today); widen dateFrom if that matters.
    if (i < 0 || !me.departureTime || i === st.length - 1) continue; // train ends here: nothing to board
    for (const od of r.operatingDates) {
      deps.push({ id: `${r.scheduleId}/${r.orderId}/${od}`, t: `${addDays(od, me.departureDay ?? 0)}T${me.departureTime}`,
        num: r.nationalNumber, cat: r.commercialCategorySymbol, name: r.name, from: name(st[0].stationId), to: name(st[st.length - 1].stationId),
        dir: name(st[i + 1].stationId) === TOWARD_POZNAN ? "poznan" : "jarocin", peron: me.departurePlatform });
    }
  }
  plan = { day, deps: deps.sort((a, b) => a.t.localeCompare(b.t)) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const { data: u } = await sb.auth.getUser(token);
  const email = u.user?.email?.toLowerCase();
  if (!email) return json({ error: "Zaloguj się." }, 401);
  const { data: mem } = await sb.from("domek_members").select("email").eq("email", email).maybeSingle();
  if (!mem) return json({ error: "Brak dostępu." }, 403);
  try {
    if (live && Date.now() - live.at < 90e3) return new Response(live.body, { headers: { ...cors, "Content-Type": "application/json" } });
    const now = warsaw(), day = now.slice(0, 10);
    if (plan?.day !== day) await loadPlan(day);
    const ops = await plk(`/operations?stations=${STATION}&withPlanned=true`).catch(() => null);
    const st = new Map<string, { delay?: number; cancelled?: boolean }>();
    for (const tr of ops?.trains ?? []) {
      const me = tr.stations?.find((s: { stationId: number }) => s.stationId === STATION);
      st.set(`${tr.scheduleId}/${tr.orderId}/${tr.operatingDate}`, { delay: me?.departureDelayMinutes ?? undefined, cancelled: tr.trainStatus === "X" || !!me?.isCancelled });
    }
    // naive local strings on both sides, so shifting by the delay as if UTC is exact (except across a DST switch)
    const leaves = (d: Dep) => new Date(Date.parse(d.t + "Z") + (d.delay ?? 0) * 60e3).toISOString().slice(0, 19);
    const deps = plan!.deps.map((d) => ({ ...d, ...st.get(d.id) })).filter((d) => leaves(d) >= now)
      .slice(0, 12);
    const body = JSON.stringify({ now, live: !!ops, deps });
    live = { at: Date.now(), body };
    return new Response(body, { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
