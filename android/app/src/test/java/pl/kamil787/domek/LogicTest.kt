package pl.kamil787.domek

import java.time.LocalDate
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    private fun d(s: String) = LocalDate.parse(s)

    @Test fun weeklyLikeTheWebApp() =
        assertEquals(listOf(d("2026-01-19")), occ(Sched(start = "2026-01-05", every = 2, unit = "w"), d("2026-01-06"), d("2026-02-01")))

    @Test fun monthlyClampsToMonthEnd() =
        assertEquals(listOf(d("2027-01-31"), d("2027-02-28")), occ(Sched(start = "2027-01-31", unit = "m"), d("2027-01-01"), d("2027-03-01")))

    @Test fun datesSkipDoneOne() =
        assertEquals(listOf(d("2026-12-22")), occ(Sched("dates", dates = listOf("2026-12-20", "2026-12-22"), doneOn = "2026-12-20"), d("2026-12-18"), d("2027-01-30")))

    @Test fun lateBillComesFirstOnToday() {
        val today = d("2026-12-18")
        val items = upcoming(today, listOf(Termin("szklo", null, Sched("dates", dates = listOf("2026-12-18")))),
            listOf(Bill("Prąd", 120.5, "2026-12-15", false), Bill("Woda", 40.0, "2026-12-10", true)), emptyList())
        assertEquals(2, items.size)
        assertEquals("Rachunek: Prąd · 120,50 zł", items[0].title)
        assertEquals("3 dni po terminie", whenText(today, items[0]))
        assertEquals("dziś", whenText(today, items[1]))
    }

    @Test fun yearlyEventRepeats() {
        val items = upcoming(d("2026-12-18"), emptyList(), emptyList(), listOf(Event("urodziny", "Ania", "2020-12-25", null, "y")))
        assertEquals(d("2026-12-25"), items.single().date)
        assertEquals("za 7 dni", whenText(d("2026-12-18"), items.single()))
    }

    @Test fun nextTrainCountsDelayAndSkipsCancelled() {
        val now = LocalDateTime.parse("2026-12-18T07:15:00")
        val deps = listOf(
            Dep("2026-12-18T07:10:00", "poznan", 10, false),
            Dep("2026-12-18T07:20:00", "poznan", null, true),
            Dep("2026-12-19T06:00:00", "jarocin", 0, false),
        )
        assertEquals("7:10 +10 min", trainText(nextTrain(deps, "poznan", now)!!, now))
        assertEquals("6:00 jutro", trainText(nextTrain(deps, "jarocin", now)!!, now))
        assertTrue(nextTrain(deps, "poznan", now.plusMinutes(30)) == null)
    }
}
