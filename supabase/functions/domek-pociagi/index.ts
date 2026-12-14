// Odjazdy pociągów ze stacji Sulęcinek z API PLK (pdp-api.plk-sa.pl). Klucz API leży w tabeli domek_config (k='plk_key'),
// dostępnej tylko dla service role, więc nigdy nie trafia do przeglądarki. Tylko dla zalogowanych członków Domku.
// action=rozklad: pociągi na każdy dzień tygodnia (do planera dojazdów w profilu).
// action=cron (pg_cron co 5 min, z sekretem z domek_config): push o opóźnieniu/odwołaniu pociągu z planu tygodnia danej osoby.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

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
  // fullRoute gives the first and last station, i.e. where the train comes from and goes to. A week ahead feeds the planner too (~1 MB, once a day).
  const d = await plk(`/schedules?stations=${STATION}&fullRoute=true&dateFrom=${day}&dateTo=${addDays(day, 7)}`);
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

async function ensurePlan(day: string) { if (plan?.day !== day) await loadPlan(day); return plan!.deps; }
async function liveStatus() {
  const ops = await plk(`/operations?stations=${STATION}&withPlanned=true`).catch(() => null);
  const st = new Map<string, { delay?: number; cancelled?: boolean }>();
  for (const tr of ops?.trains ?? []) {
    const me = tr.stations?.find((s: { stationId: number }) => s.stationId === STATION);
    st.set(`${tr.scheduleId}/${tr.orderId}/${tr.operatingDate}`, { delay: me?.departureDelayMinutes ?? undefined, cancelled: tr.trainStatus === "X" || !!me?.isCancelled });
  }
  return ops ? st : null;
}
// naive local strings on both sides, so shifting by the delay as if UTC is exact (except across a DST switch)
const shift = (t: string, min: number) => new Date(Date.parse(t + "Z") + min * 60e3).toISOString().slice(0, 19);
const hm = (t: string) => t.slice(11, 16).replace(/^0/, "");
const DIR = { poznan: "do Poznania", jarocin: "do Jarocina" } as const;

// trains per weekday (0 = Sunday, like JS getDay) from the next 7 days, for the planner's pickers
async function rozklad() {
  const now = warsaw(), deps = await ensurePlan(now.slice(0, 10)), days: Record<number, unknown[]> = {};
  for (let i = 0; i < 7; i++) {
    const day = addDays(now.slice(0, 10), i), dow = new Date(day + "T12:00:00Z").getUTCDay();
    days[dow] = deps.filter((d) => d.t.startsWith(day)).map((d) => ({ dir: d.dir, hm: d.t.slice(11, 16), to: d.to, from: d.from, num: `${d.cat} ${d.num}` }));
  }
  return { days };
}

type Leg = { email: string; who: string; leg: "tam" | "powrot"; dir: "poznan" | "jarocin"; t: string };
type Sent = Record<string, { day: string; delay: number; x?: boolean }>;
// Which commute trains are worth checking now: from 75 min before the planned departure until 30 min after it (a late train still matters).
export function dueLegs(plany: { data: { who?: string; days?: Record<string, Record<string, unknown>> } }[], now: string): Leg[] {
  const day = now.slice(0, 10), dow = new Date(day + "T12:00:00Z").getUTCDay(), out: Leg[] = [];
  for (const p of plany) {
    const d = p.data.days?.[dow], email = String(p.data.who || "");
    if (!email || !d?.on || d.how !== "pociag") continue;
    for (const leg of ["tam", "powrot"] as const) {
      const [dir, time] = String(d[leg] || "").split("|");
      if ((dir !== "poznan" && dir !== "jarocin") || !/^\d\d:\d\d$/.test(time)) continue;
      const t = `${day}T${time}:00`;
      if (now >= shift(t, -75) && now <= shift(t, 30)) out.push({ email, who: email.split("@")[0], leg, dir, t });
    }
  }
  return out;
}
// Decide what (if anything) to tell about one train. Delay ≥ 5 min, or it grew by ≥ 5 since last push; cancellation once.
export function verdict(leg: Leg, dep: Dep & { delay?: number; cancelled?: boolean } | undefined, last: Sent[string] | undefined, deps: (Dep & { cancelled?: boolean })[], now: string) {
  if (!dep) return null;
  const day = leg.t.slice(0, 10), prev = last?.day === day ? last : undefined, delay = dep.delay ?? 0;
  if (shift(dep.t, delay) < now) return null; // already gone
  const name = `Pociąg ${hm(dep.t)} ${DIR[dep.dir]}`;
  if (dep.cancelled) {
    if (prev?.x) return null;
    const alt = deps.find((d) => d.dir === dep.dir && d.t > dep.t && !d.cancelled);
    return { state: { day, delay, x: true }, msg: { title: `${name} odwołany`, body: alt ? `Najbliższy następny ${DIR[dep.dir]}: ${hm(alt.t)}.` : "Sprawdź inne połączenie.", tag: `pociag-${leg.email}-${leg.leg}` } };
  }
  if (delay < 5 || (prev && delay - prev.delay < 5)) return null;
  return { state: { day, delay }, msg: { title: `${name}: +${delay} min`, body: `${leg.leg === "powrot" ? "Powrót: w Sulęcinku" : "Odjazd z Sulęcinka"} ok. ${hm(shift(dep.t, delay))}. ${dep.cat} ${dep.num} → ${dep.to}`, tag: `pociag-${leg.email}-${leg.leg}` } };
}

async function cron() {
  const now = warsaw();
  const { data: plany } = await sb.from("domek_docs").select("data").eq("coll", "plany");
  const legs = dueLegs(plany || [], now);
  if (!legs.length) return { now, legs: 0 }; // nobody on the way: no PLK calls
  const deps = await ensurePlan(now.slice(0, 10)), st = await liveStatus();
  if (!st) return { now, legs: legs.length, live: false };
  const merged = deps.filter((d) => d.t.startsWith(now.slice(0, 10))).map((d) => ({ ...d, ...st.get(d.id) }));
  const { data: row } = await sb.from("domek_config").select("v").eq("k", "pociag_sent").maybeSingle();
  const sent: Sent = row ? JSON.parse(row.v) : {};
  const out: Record<string, unknown> = {};
  for (const leg of legs) {
    const k = `${leg.email}:${leg.leg}`, dep = merged.find((d) => d.dir === leg.dir && d.t.slice(0, 16) === leg.t.slice(0, 16));
    const v = verdict(leg, dep, sent[k], merged, now);
    if (!v) { out[k] = dep ? { delay: dep.delay ?? 0 } : "brak pociągu"; continue; }
    sent[k] = v.state; out[k] = await push(leg.email, v.msg);
  }
  await sb.from("domek_config").upsert({ k: "pociag_sent", v: JSON.stringify(sent) });
  return { now, out };
}
async function push(email: string, msg: { title: string; body: string; tag: string }) {
  const { data: c } = await sb.from("domek_config").select("k,v").in("k", ["vapid_public", "vapid_private"]);
  const v = Object.fromEntries((c || []).map((r) => [r.k, r.v]));
  webpush.setVapidDetails("mailto:domek@example.invalid", v.vapid_public, v.vapid_private);
  const { data } = await sb.from("domek_push").select("endpoint,sub").eq("email", email);
  let ok = 0;
  for (const r of data || []) {
    try { await webpush.sendNotification(r.sub, JSON.stringify(msg), { TTL: 1800, urgency: "high" }); ok++; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await sb.from("domek_push").delete().eq("endpoint", r.endpoint); }
  }
  return { sent: ok, devices: (data || []).length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  if (body.action === "cron") {
    const { data: sec } = await sb.from("domek_config").select("v").eq("k", "cron_secret").maybeSingle();
    if (!sec?.v || body.secret !== sec.v) return json({ error: "secret" }, 403);
    try { return json(await cron()); } catch (e) { return json({ error: String((e as Error).message || e) }, 502); }
  }
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const { data: u } = await sb.auth.getUser(token);
  const email = u.user?.email?.toLowerCase();
  if (!email) return json({ error: "Zaloguj się." }, 401);
  const { data: mem } = await sb.from("domek_members").select("email").eq("email", email).maybeSingle();
  if (!mem) return json({ error: "Brak dostępu." }, 403);
  try {
    if (body.action === "rozklad") return json(await rozklad());
    if (live && Date.now() - live.at < 90e3) return new Response(live.body, { headers: { ...cors, "Content-Type": "application/json" } });
    const now = warsaw(), st = await liveStatus(), all = await ensurePlan(now.slice(0, 10));
    const deps = all.map((d) => ({ ...d, ...st?.get(d.id) })).filter((d) => shift(d.t, d.delay ?? 0) >= now).slice(0, 12);
    const out = JSON.stringify({ now, live: !!st, deps });
    live = { at: Date.now(), body: out };
    return new Response(out, { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
