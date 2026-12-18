package pl.kamil787.domek

import android.content.Context
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject

// Supabase project shared with the web app (same public key as index.html).
const val SB_URL = "https://vecgaschmlrptloncaby.supabase.co"
const val SB_KEY = "sb_publishable_db5u20YmJPH3LoLNsLJMLQ_gdPtgmuT"
const val WEB_URL = "https://kamil787pl.github.io/domek/"
const val WEATHER_URL = "https://api.open-meteo.com/v1/forecast?latitude=52.137&longitude=17.309&current=temperature_2m,weather_code,is_day&timezone=Europe%2FWarsaw"

class HttpError(val code: Int, body: String) : Exception("HTTP $code: ${body.take(200)}")
class NotMember : Exception("not a Domek member")

object Data {
    fun prefs(ctx: Context) = ctx.getSharedPreferences("domek", Context.MODE_PRIVATE)

    private fun http(url: String, method: String = "GET", body: String? = null, token: String? = null, sb: Boolean = true): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 10_000
        c.readTimeout = 15_000
        if (sb) c.setRequestProperty("apikey", SB_KEY)
        if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        try {
            val code = c.responseCode
            val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) throw HttpError(code, text)
            return text
        } finally {
            c.disconnect()
        }
    }

    private fun saveSession(ctx: Context, json: String) {
        val o = JSONObject(json)
        prefs(ctx).edit()
            .putString("access", o.getString("access_token"))
            .putString("refresh", o.getString("refresh_token"))
            .putLong("expires", System.currentTimeMillis() + o.optLong("expires_in", 3600) * 1000)
            .putString("user", o.optJSONObject("user")?.optString("email") ?: "")
            .apply()
    }

    /** Same login as the web app: a name maps to <name>@domek.local. Only tokens are kept, never the password. */
    fun login(ctx: Context, name: String, password: String) {
        val v = name.trim().lowercase()
        val email = if ("@" in v) v else "$v@domek.local"
        val body = JSONObject().put("email", email).put("password", password).toString()
        saveSession(ctx, http("$SB_URL/auth/v1/token?grant_type=password", "POST", body))
        checkMember(ctx)
    }

    /** One-time code from the web app's profile (edge fn domek-apka): its own new session, no password typed. */
    fun loginWithCode(ctx: Context, code: String) {
        val body = JSONObject().put("type", "magiclink").put("token_hash", code).toString()
        saveSession(ctx, http("$SB_URL/auth/v1/verify", "POST", body))
        checkMember(ctx)
    }

    private fun checkMember(ctx: Context) {
        // same Supabase project as Licznik siłowni, so other accounts log in fine but see no Domek data
        val member = runCatching { http("$SB_URL/rest/v1/rpc/domek_is_member", "POST", "{}", prefs(ctx).getString("access", null)).trim() == "true" }.getOrDefault(true)
        if (!member) { logout(ctx); throw NotMember() }
    }

    fun logout(ctx: Context) = prefs(ctx).edit().clear().apply()

    fun loggedIn(ctx: Context) = prefs(ctx).getString("refresh", null) != null

    fun userName(ctx: Context) = prefs(ctx).getString("user", "")!!.substringBefore("@").replaceFirstChar { it.uppercase() }

    @Synchronized
    private fun token(ctx: Context): String? {
        val p = prefs(ctx)
        val refresh = p.getString("refresh", null) ?: return null
        if (p.getLong("expires", 0) > System.currentTimeMillis() + 60_000) return p.getString("access", null)
        try {
            saveSession(ctx, http("$SB_URL/auth/v1/token?grant_type=refresh_token", "POST", JSONObject().put("refresh_token", refresh).toString()))
        } catch (e: HttpError) {
            if (e.code in 400..401) logout(ctx) // session revoked or password changed: ask to log in again
            throw e
        }
        return p.getString("access", null)
    }

    /** Fetches weather, Domek data and trains into prefs. Each part fails alone and keeps its last good copy. */
    fun refresh(ctx: Context) {
        val p = prefs(ctx)
        runCatching { p.edit().putString("weather", http(WEATHER_URL, sb = false)).apply() }
        val t = runCatching { token(ctx) }.getOrNull() ?: return
        runCatching {
            p.edit().putString("docs", http("$SB_URL/rest/v1/domek_docs?select=coll,data&coll=in.(terminy,rachunki,wydarzenia)", token = t))
                .putLong("updated", System.currentTimeMillis()).apply()
        }
        try {
            p.edit().putString("trains", http("$SB_URL/functions/v1/domek-pociagi", "POST", "{}", t)).apply()
        } catch (e: HttpError) {
            if (e.code == 403) logout(ctx) // signed in with an account that is not a Domek member
        } catch (_: Exception) {}
    }

    // ---- parsing cached JSON into Logic types ----

    private fun JSONObject.str(k: String): String? = if (isNull(k)) null else optString(k).takeIf { it.isNotEmpty() }

    fun docs(ctx: Context): Triple<List<Termin>, List<Bill>, List<Event>>? {
        val arr = runCatching { JSONArray(prefs(ctx).getString("docs", null) ?: return null) }.getOrNull() ?: return null
        val terminy = mutableListOf<Termin>(); val bills = mutableListOf<Bill>(); val events = mutableListOf<Event>()
        for (i in 0 until arr.length()) runCatching {
            val row = arr.getJSONObject(i); val o = row.getJSONObject("data")
            when (row.getString("coll")) {
                "terminy" -> {
                    val dates = o.optJSONArray("dates")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList()
                    terminy.add(Termin(o.optString("kind", "inne"), o.str("label"),
                        Sched(o.optString("mode", "repeat"), dates, o.str("start"), o.optInt("every", 1), o.optString("unit", "w"), o.str("doneOn"))))
                }
                "rachunki" -> o.str("due")?.let { due ->
                    bills.add(Bill(o.optString("name"), o.optDouble("amount").takeUnless { it.isNaN() }, due, o.optBoolean("paid")))
                }
                "wydarzenia" -> o.str("date")?.let { date ->
                    events.add(Event(o.optString("type", "wydarzenie"), o.str("title"), date, o.str("time"), o.str("repeat")))
                }
            }
        }
        return Triple(terminy, bills, events)
    }

    fun trains(ctx: Context): List<Dep> {
        val o = runCatching { JSONObject(prefs(ctx).getString("trains", null) ?: return emptyList()) }.getOrNull() ?: return emptyList()
        val a = o.optJSONArray("deps") ?: return emptyList()
        return List(a.length()) { a.getJSONObject(it) }.map {
            Dep(it.getString("t"), it.optString("dir"), if (it.has("delay") && !it.isNull("delay")) it.getInt("delay") else null, it.optBoolean("cancelled"))
        }
    }

    /** "☀️ 3° bezchmurnie", or null without data. */
    fun weather(ctx: Context): String? {
        val c = runCatching { JSONObject(prefs(ctx).getString("weather", null) ?: return null).getJSONObject("current") }.getOrNull() ?: return null
        val (emoji, words) = WMO[c.optInt("weather_code")] ?: ("🌡️" to "")
        val e = if (c.optInt("is_day", 1) == 0 && emoji == "☀️") "🌙" else emoji
        return "$e ${Math.round(c.optDouble("temperature_2m"))}° $words".trim()
    }
}
