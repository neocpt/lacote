package com.neo.lacote

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/** Garde les notifications d'achat et de vente de Trade Republic. Celles des autres applis sont ignorées sans être lues. */
class TradeListener : NotificationListenerService() {
    override fun onNotificationPosted(n: StatusBarNotification) = read(n)

    // Rattrape celles encore affichées, par exemple après un redémarrage
    override fun onListenerConnected() {
        try { activeNotifications?.forEach { read(it) } } catch (e: Exception) { }
    }

    private fun read(n: StatusBarNotification) {
        if (n.packageName != APP || n.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val x = n.notification.extras
        val title = x.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = (x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
        try { keep(this, n.key, n.postTime, title, text) } catch (e: Exception) { }
    }

    companion object {
        const val APP = "de.traderepublic.app"
        private val TRADE = Regex("ex[ée]cut|ausgef|achat|achet|vente|vendu|\\bbuy|bought|\\bsell|\\bsold|kauf|\\bordre|\\border|plan d|savings plan|sparplan|saveback|round.?up|arrondi", RegexOption.IGNORE_CASE)
        private val OTHER = Regex("\\bcarte\\b|\\bcard\\b|\\bkarte\\b|virement|transfer|überweis|\\bcode\\b|\\bpin\\b", RegexOption.IGNORE_CASE)

        /** Enregistre une notification une seule fois ; renvoie vrai si elle est nouvelle. */
        @Synchronized
        fun keep(c: Context, key: String, time: Long, title: String, text: String): Boolean {
            val all = "$title $text"
            if (!TRADE.containsMatchIn(all) || OTHER.containsMatchIn(all)) return false
            val hash = (key + all).hashCode().toString()
            val seen = Data.list(c, "trnSeen")
            // La même notification peut être envoyée plusieurs fois de suite
            if (seen.any { it.optString("h") == hash && kotlin.math.abs(it.optLong("t") - time) < 600_000 }) return false
            Data.put(c, "trnSeen", JSONArray(seen.takeLast(99) + JSONObject().put("h", hash).put("t", time)).toString())
            Data.put(c, "trn", JSONArray(Data.list(c, "trn").takeLast(49) + JSONObject().put("id", "tn$time$hash").put("t", time)
                .put("title", title.take(200)).put("text", text.take(500))).toString())
            return true
        }

        @Synchronized
        fun drop(c: Context, id: String) = Data.put(c, "trn", JSONArray(Data.list(c, "trn").filter { it.optString("id") != id }).toString())

        fun allowed(c: Context) = android.provider.Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners").orEmpty()
            .split(':').any { ComponentName.unflattenFromString(it) == ComponentName(c, TradeListener::class.java) }
    }
}
