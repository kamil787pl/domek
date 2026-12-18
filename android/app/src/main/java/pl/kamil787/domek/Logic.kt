package pl.kamil787.domek

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt

// Pure logic, ported from index.html (occ, events, inDays) so the widget lists the same dates as the Start tab.

data class Sched(
    val mode: String = "repeat", val dates: List<String> = emptyList(), val start: String? = null,
    val every: Int = 1, val unit: String = "w", val doneOn: String? = null,
)

data class Bill(val name: String, val amount: Double?, val due: String, val paid: Boolean)
data class Termin(val kind: String, val label: String?, val sched: Sched)
data class Event(val type: String, val title: String?, val date: String, val time: String?, val repeat: String?)
data class Item(val date: LocalDate, val title: String, val emoji: String, val late: Boolean, val due: LocalDate)
data class Dep(val t: String, val dir: String, val delay: Int?, val cancelled: Boolean)

val KINDS = mapOf(
    "zmieszane" to "Zmieszane", "szklo" to "Szkło", "makulatura" to "Makulatura", "plastik" to "Metale i plastik",
    "bio" to "Bio", "szambo" to "Wywóz szamba", "inne" to "Inne",
)
val ETYPES = mapOf(
    "lekarz" to "Lekarz / zdrowie", "urodziny" to "Urodziny / rocznica", "auto" to "Auto / przegląd",
    "naprawa" to "Serwis / naprawa", "spotkanie" to "Spotkanie", "zwierzak" to "Zwierzak / weterynarz",
    "szkola" to "Szkoła / przedszkole", "podroz" to "Wyjazd / podróż", "sport" to "Sport / zajęcia",
    "praca" to "Praca / urząd", "ogrod" to "Dom i ogród", "swieto" to "Święto / prezent", "uroda" to "Fryzjer / uroda",
    "wydarzenie" to "Inne",
)
val EMOJI = mapOf(
    "zmieszane" to "🗑️", "szklo" to "🍾", "makulatura" to "📦", "plastik" to "🥫", "bio" to "🍂", "szambo" to "🚛",
    "bill" to "🧾", "lekarz" to "🩺", "urodziny" to "🎂", "auto" to "🚗", "naprawa" to "🔧", "spotkanie" to "👥",
    "zwierzak" to "🐾", "szkola" to "🎒", "podroz" to "🧳", "sport" to "⚽", "praca" to "💼", "ogrod" to "🌱",
    "swieto" to "🎁", "uroda" to "✂️",
)

private fun d(s: String): LocalDate = LocalDate.parse(s)
private fun diff(a: LocalDate, b: LocalDate) = ChronoUnit.DAYS.between(a, b)

/** Occurrences of a schedule between from and to, inclusive (same rules as occ() in index.html). */
fun occ(s: Sched, from: LocalDate, to: LocalDate): List<LocalDate> {
    val done = s.doneOn?.let { runCatching { d(it) }.getOrNull() }
    if (s.mode == "dates") return s.dates.mapNotNull { runCatching { d(it) }.getOrNull() }
        .filter { it in from..to && it != done }.sorted()
    val start = s.start?.let { runCatching { d(it) }.getOrNull() } ?: return emptyList()
    val ev = max(1, s.every) * (if (s.unit == "y") 12 else 1)
    val step = if (s.unit == "m" || s.unit == "y") null else (if (s.unit == "d") 1 else 7) * ev
    val gap = diff(start, from).toDouble()
    var k = if (step != null) max(0, floor(gap / step).toInt()) else max(0, floor(gap / 31 / ev).toInt() - 1)
    val out = mutableListOf<LocalDate>()
    repeat(500) {
        val x = if (step != null) start.plusDays(k.toLong() * step) else start.plusMonths(k.toLong() * ev)
        if (x > to) return out
        if (x >= from && x != done) out.add(x)
        k++
    }
    return out
}

/** Upcoming pickups, unpaid bills and events from today to today+days, soonest first; overdue bills sit on today. */
fun upcoming(today: LocalDate, terminy: List<Termin>, bills: List<Bill>, events: List<Event>, days: Long = 42): List<Item> {
    val to = today.plusDays(days)
    val out = mutableListOf<Item>()
    for (t in terminy) for (x in occ(t.sched, today, to))
        out.add(Item(x, t.label?.takeIf { it.isNotBlank() } ?: KINDS[t.kind] ?: "Termin", EMOJI[t.kind] ?: "📅", false, x))
    for (b in bills) {
        if (b.paid) continue
        val due = runCatching { d(b.due) }.getOrNull() ?: continue
        if (due > to) continue
        val amt = b.amount?.takeIf { it > 0 }?.let { " · " + zl(it) } ?: ""
        out.add(Item(maxOf(due, today), "Rachunek: ${b.name}$amt", EMOJI["bill"]!!, due < today, due))
    }
    for (e in events) {
        val s = if (!e.repeat.isNullOrEmpty()) Sched("repeat", start = e.date, every = 1, unit = e.repeat) else Sched("dates", dates = listOf(e.date))
        val title = (e.time?.takeIf { it.isNotBlank() }?.let { "$it · " } ?: "") + (e.title?.takeIf { it.isNotBlank() } ?: ETYPES[e.type] ?: "Wydarzenie")
        for (x in occ(s, today, to)) out.add(Item(x, title, EMOJI[e.type] ?: "📅", false, x))
    }
    return out.sortedWith(compareBy({ it.date }, { !it.late }))
}

fun zl(n: Double): String {
    val r = (n * 100).roundToInt()
    return if (r % 100 == 0) "${r / 100} zł" else "%d,%02d zł".format(r / 100, r % 100)
}

/** "dziś", "jutro", "za 3 dni", "2 dni po terminie" — words as on the Start tab. */
fun whenText(today: LocalDate, item: Item): String {
    if (item.late) {
        val n = diff(item.due, today)
        return if (n == 1L) "1 dzień po terminie" else "$n dni po terminie"
    }
    val n = diff(today, item.date)
    return when {
        n == 0L -> "dziś"
        n == 1L -> "jutro"
        n < 14 -> "za $n dni"
        else -> "za ${(n / 7.0).roundToInt()} tyg."
    }
}

/** Next train per direction that has not left yet (counting its delay); now is Warsaw local time. */
fun nextTrain(deps: List<Dep>, dir: String, now: LocalDateTime): Dep? =
    deps.filter { it.dir == dir && !it.cancelled }
        .firstOrNull { runCatching { LocalDateTime.parse(it.t).plusMinutes((it.delay ?: 0).toLong()) >= now }.getOrDefault(false) }

fun trainText(dep: Dep, now: LocalDateTime): String {
    val t = LocalDateTime.parse(dep.t)
    val hm = "%d:%02d".format(t.hour, t.minute)
    val day = if (t.toLocalDate() != now.toLocalDate()) " jutro" else ""
    val late = dep.delay?.takeIf { it > 0 }?.let { " +$it min" } ?: ""
    return hm + day + late
}

val WMO = mapOf(
    0 to ("☀️" to "bezchmurnie"), 1 to ("🌤️" to "przeważnie słonecznie"), 2 to ("⛅" to "częściowe zachmurzenie"),
    3 to ("☁️" to "pochmurno"), 45 to ("🌫️" to "mgła"), 48 to ("🌫️" to "szadź"), 51 to ("🌦️" to "lekka mżawka"),
    53 to ("🌦️" to "mżawka"), 55 to ("🌧️" to "gęsta mżawka"), 56 to ("🌧️" to "marznąca mżawka"), 57 to ("🌧️" to "marznąca mżawka"),
    61 to ("🌦️" to "słaby deszcz"), 63 to ("🌧️" to "deszcz"), 65 to ("🌧️" to "ulewa"), 66 to ("🌧️" to "marznący deszcz"),
    67 to ("🌧️" to "marznący deszcz"), 71 to ("🌨️" to "słaby śnieg"), 73 to ("🌨️" to "śnieg"), 75 to ("❄️" to "intensywny śnieg"),
    77 to ("🌨️" to "ziarna śniegu"), 80 to ("🌦️" to "przelotny deszcz"), 81 to ("🌧️" to "przelotne opady"),
    82 to ("⛈️" to "silne ulewy"), 85 to ("🌨️" to "przelotny śnieg"), 86 to ("❄️" to "śnieżyca"), 95 to ("⛈️" to "burza"),
    96 to ("⛈️" to "burza z gradem"), 99 to ("⛈️" to "burza z gradem"),
)
