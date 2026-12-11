// Pogoda z Foreca dla Domku. Dane logowania w sekretach: FORECA_KEY albo FORECA_USER + FORECA_PASS.
const BASE = Deno.env.get('FORECA_BASE') ?? 'https://pfa.foreca.com';
const PLACE = Deno.env.get('FORECA_PLACE') ?? 'Sulęcinek';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type' };
let token = Deno.env.get('FORECA_KEY') ?? '', tokenUntil = token ? Infinity : 0;
let loc = '', cache: { at: number; body: string } | null = null;

async function auth() {
  if (Date.now() < tokenUntil) return token;
  const r = await fetch(`${BASE}/authorize/token?expire_hours=720`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: Deno.env.get('FORECA_USER'), password: Deno.env.get('FORECA_PASS') }) });
  if (!r.ok) throw new Error('auth ' + r.status);
  const j = await r.json();
  token = j.access_token; tokenUntil = Date.now() + (j.expires_in - 3600) * 1000;
  return token;
}
async function get(path: string) {
  const r = await fetch(BASE + path, { headers: { Authorization: 'Bearer ' + await auth() } });
  if (!r.ok) throw new Error(path.split('?')[0] + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    // 20 min cache: keeps us far under the Freemium 2000 calls/day whoever opens the app
    if (!cache || Date.now() - cache.at > 20 * 60e3) {
      if (!loc) { const s = await get(`/api/v1/location/search/${encodeURIComponent(PLACE)}?country=PL&lang=pl`); const l = s.locations[0]; loc = `${l.lon},${l.lat}`; }
      const [c, d] = await Promise.all([get(`/api/v1/current/${loc}?lang=pl`), get(`/api/v1/forecast/daily/${loc}?periods=5&lang=pl`)]);
      cache = { at: Date.now(), body: JSON.stringify({ place: PLACE, current: c.current, daily: d.forecast }) };
    }
    return new Response(cache.body, { headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
});
