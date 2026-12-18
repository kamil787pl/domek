package pl.kamil787.domek

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.SpannableString
import android.text.style.StyleSpan
import android.view.View
import android.widget.RemoteViews
import com.google.androidbrowserhelper.trusted.LauncherActivity
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.concurrent.thread

class DomekWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        renderAll(ctx) // cached data at once, fresh data after the fetch
        refreshAsync(ctx)
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, options: Bundle) = render(ctx, mgr, id)

    override fun onReceive(ctx: Context, intent: Intent) {
        super.onReceive(ctx, intent)
        if (intent.action == REFRESH) refreshAsync(ctx)
    }

    private fun refreshAsync(ctx: Context) {
        val pending = goAsync()
        thread {
            try { Data.refresh(ctx) } finally { renderAll(ctx); pending.finish() }
        }
    }

    companion object {
        const val REFRESH = "pl.kamil787.domek.REFRESH"
        private val ROWS = intArrayOf(R.id.row0, R.id.row1, R.id.row2, R.id.row3, R.id.row4, R.id.row5, R.id.row6, R.id.row7)
        private val TITLES = intArrayOf(R.id.t0, R.id.t1, R.id.t2, R.id.t3, R.id.t4, R.id.t5, R.id.t6, R.id.t7)
        private val WHENS = intArrayOf(R.id.w0, R.id.w1, R.id.w2, R.id.w3, R.id.w4, R.id.w5, R.id.w6, R.id.w7)
        private val WARSAW: ZoneId = ZoneId.of("Europe/Warsaw")
        private const val INK = 0xFF0F172A.toInt()
        private const val GREEN = 0xFF166534.toInt()
        private const val RED = 0xFFB91C1C.toInt()

        fun renderAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            for (id in mgr.getAppWidgetIds(ComponentName(ctx, DomekWidget::class.java))) render(ctx, mgr, id)
        }

        private fun bold(s: String) = SpannableString(s).apply { setSpan(StyleSpan(Typeface.BOLD), 0, length, 0) }

        fun render(ctx: Context, mgr: AppWidgetManager, id: Int) {
            val v = RemoteViews(ctx.packageName, R.layout.widget)
            val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            val open = Intent(ctx, if (Data.loggedIn(ctx)) LauncherActivity::class.java else MainActivity::class.java)
            v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(ctx, 0, open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags))
            v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(ctx, 1,
                Intent(ctx, DomekWidget::class.java).setAction(REFRESH), flags))

            v.setTextViewText(R.id.weather, Data.weather(ctx) ?: "Domek")

            // trains: next one each way, or the line hides
            val now = LocalDateTime.now(WARSAW)
            val deps = Data.trains(ctx)
            val parts = listOf("poznan" to "→ Poznań", "jarocin" to "← Jarocin").mapNotNull { (dir, label) ->
                nextTrain(deps, dir, now)?.let { "$label ${trainText(it, now)}" }
            }
            v.setViewVisibility(R.id.trains, if (parts.isEmpty()) View.GONE else View.VISIBLE)
            v.setTextViewText(R.id.trains, "🚆 " + parts.joinToString("   "))

            // how many rows fit: ~26 dp a row under ~84 dp of header, weather and trains
            val h = mgr.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180)
            val fit = ((h - (if (parts.isEmpty()) 60 else 84)) / 26).coerceIn(1, ROWS.size)

            val today = LocalDate.now(WARSAW)
            val docs = Data.docs(ctx)
            val items = docs?.let { (t, b, e) -> upcoming(today, t, b, e) } ?: emptyList()
            for (i in ROWS.indices) {
                val x = items.getOrNull(i)
                if (x == null || i >= fit) { v.setViewVisibility(ROWS[i], View.GONE); continue }
                v.setViewVisibility(ROWS[i], View.VISIBLE)
                v.setTextViewText(TITLES[i], "${x.emoji} ${x.title}")
                val w = whenText(today, x)
                val soon = x.late || x.date <= today.plusDays(1)
                v.setTextViewText(WHENS[i], if (soon) bold(w) else w)
                v.setTextColor(WHENS[i], if (x.late) RED else if (soon) GREEN else INK)
            }
            val empty = when {
                !Data.loggedIn(ctx) -> "Stuknij, aby zalogować się do Domku."
                docs == null -> "Wczytuję…"
                items.isEmpty() -> "Brak terminów w najbliższych 6 tygodniach."
                else -> null
            }
            v.setViewVisibility(R.id.empty, if (empty == null) View.GONE else View.VISIBLE)
            v.setTextViewText(R.id.empty, empty ?: "")
            v.setTextColor(R.id.empty, Color.argb(200, 15, 23, 42))
            mgr.updateAppWidget(id, v)
        }
    }
}
