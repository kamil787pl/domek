package pl.kamil787.domek

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import kotlin.concurrent.thread

/** Login for the widget, plus shortcuts to add the widget and open the web app. */
class MainActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        setContentView(R.layout.main)
        findViewById<Button>(R.id.login).setOnClickListener { login() }
        findViewById<Button>(R.id.logout).setOnClickListener { Data.logout(this); DomekWidget.renderAll(this); show() }
        findViewById<Button>(R.id.pin).setOnClickListener {
            val mgr = getSystemService(AppWidgetManager::class.java)
            if (mgr.isRequestPinAppWidgetSupported) mgr.requestPinAppWidget(ComponentName(this, DomekWidget::class.java), null, null)
            else msg("Przytrzymaj palec na ekranie głównym, wybierz Widżety i znajdź Domek.")
        }
        findViewById<Button>(R.id.open).setOnClickListener { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(WEB_URL))) }
        show()
    }

    private fun msg(s: String) { findViewById<TextView>(R.id.msg).text = s }

    private fun show() {
        val on = Data.loggedIn(this)
        findViewById<View>(R.id.form).visibility = if (on) View.GONE else View.VISIBLE
        findViewById<View>(R.id.signed).visibility = if (on) View.VISIBLE else View.GONE
        findViewById<TextView>(R.id.who).text = if (on) "Zalogowano jako ${Data.userName(this)}." else ""
        msg("")
    }

    private fun login() {
        val name = findViewById<EditText>(R.id.name).text.toString()
        val pass = findViewById<EditText>(R.id.pass)
        if (name.isBlank() || pass.text.isEmpty()) return msg("Wpisz login i hasło.")
        msg("Loguję…")
        val p = pass.text.toString()
        thread {
            val err = runCatching { Data.login(this, name, p) }.exceptionOrNull()
            if (err == null) Data.refresh(this)
            runOnUiThread {
                if (err != null) return@runOnUiThread msg(when (err) { is NotMember -> "To konto nie ma dostępu do Domku. Zaloguj się loginem z Domku, np. Kamil."; is HttpError -> "Nie udało się zalogować: zły login lub hasło."; else -> "Brak połączenia z internetem." })
                pass.setText("")
                DomekWidget.renderAll(this)
                show()
                msg("Gotowe. Widżet pokazuje teraz dane Domku.")
            }
        }
    }
}
