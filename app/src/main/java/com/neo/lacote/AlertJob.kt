package com.neo.lacote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.net.URLEncoder
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale
import kotlin.concurrent.thread
import kotlin.math.abs

/** Toutes les 15 minutes environ, même appli fermée : alertes, rappels de résultats et widgets. */
class AlertJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread {
            val ok = try { run(this); true } catch (e: Exception) { false }
            jobFinished(params, !ok)
        }
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val JOB_ID = 1
        private const val CHANNEL = "alertes"
        private const val CHANNEL_RESULTS = "resultats"

        private fun reminders(c: Context): List<JSONObject> {
            val a = Data.obj(c, "track").optJSONArray("remind") ?: return emptyList()
            return (0 until a.length()).map { a.getJSONObject(it) }
        }

        /** Planifie la vérification si elle sert à quelque chose, l'arrête sinon. */
        fun schedule(c: Context) {
            val js = c.getSystemService(JobScheduler::class.java)
            if (pending(c).isEmpty() && reminders(c).isEmpty() && !Widgets.any(c)) { js.cancel(JOB_ID); return }
            if (js.getPendingJob(JOB_ID) != null) return
            js.schedule(
                JobInfo.Builder(JOB_ID, ComponentName(c, AlertJob::class.java))
                    .setPeriodic(15 * 60_000L)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build()
            )
        }

        fun run(c: Context) {
            val symbols = pending(c).map { it.getString("s") } + if (Widgets.any(c)) Data.tracked(c) else emptyList()
            if (symbols.isNotEmpty()) {
                val quotes = Data.refresh(c, symbols)
                fire(c, quotes)
                if (Widgets.any(c)) Data.exchange(c)
                Widgets.redraw(c)
            }
            remind(c)
        }

        private fun today() = LocalDate.now().toString()
        private fun day(ms: Long) = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalDate().toString()

        /** Une alerte de prix ne sert qu'une fois ; une alerte en pourcentage, une fois par jour. */
        private fun pending(c: Context): List<JSONObject> {
            val done = Data.obj(c, "fired")
            return Data.list(c, "alerts").filter {
                val f = done.optJSONObject(it.getString("id"))
                f == null || (it.getString("op") == "%" && day(f.optLong("t")) != today())
            }
        }

        fun check(c: Context): Boolean {
            val list = pending(c)
            return list.isNotEmpty() && fire(c, Data.refresh(c, list.map { it.getString("s") }))
        }

        @Synchronized
        private fun fire(c: Context, quotes: JSONObject): Boolean {
            val done = Data.obj(c, "fired")
            var any = false
            for (a in pending(c)) {
                val q = quotes.optJSONObject(a.getString("s")) ?: continue
                val p = q.optDouble("p")
                val target = a.getDouble("p")
                val move = (p / q.optDouble("prev") - 1) * 100
                val hit = when (a.getString("op")) {
                    ">" -> p >= target
                    "<" -> p <= target
                    // Seulement avec un cours du jour, sinon la séance de la veille compterait encore
                    else -> abs(move) >= target && day(q.optLong("t") * 1000) == today()
                }
                if (!hit) continue
                done.put(a.getString("id"), JSONObject().put("p", p).put("t", System.currentTimeMillis()))
                val cur = a.optString("c")
                val name = a.optString("n")
                val detail = when (a.getString("op")) {
                    ">" -> "Passé au-dessus de ${number(target)} $cur"
                    "<" -> "Passé en dessous de ${number(target)} $cur"
                    else -> "${signed(move)} % aujourd'hui"
                }
                notify(c, CHANNEL, a.getString("id").hashCode(), "$name : ${number(p)} $cur", if (Widgets.shut(q)) "$detail. Marché fermé, dernier cours." else detail, a.getString("s"), name)
                any = true
            }
            if (any) Data.put(c, "fired", done.toString())
            return any
        }

        /** Une fois par jour, à partir de 9 h : prévient la veille des résultats d'une entreprise suivie. */
        @Synchronized
        private fun remind(c: Context) {
            val follow = reminders(c)
            if (follow.isEmpty() || LocalTime.now().hour < 9 || Data.text(c, "remindDay") == today()) return
            val tomorrow = LocalDate.now().plusDays(1).toString()
            val told = Data.obj(c, "told")
            var failed = 0
            for (f in follow.take(40)) {
                val s = f.getString("s")
                try {
                    val url = "https://query1.finance.yahoo.com/v10/finance/quoteSummary/${URLEncoder.encode(s, "UTF-8")}?modules=calendarEvents"
                    val e = JSONObject(Net.getWithCrumb(url)).getJSONObject("quoteSummary").getJSONArray("result").getJSONObject(0)
                        .optJSONObject("calendarEvents")?.optJSONObject("earnings") ?: continue
                    val date = e.optJSONArray("earningsDate")?.optJSONObject(0)?.optString("fmt") ?: continue
                    if (date != tomorrow || told.optString(s) == date) continue
                    val guess = if (e.optBoolean("isEarningsDateEstimate")) " (date estimée)" else ""
                    notify(c, CHANNEL_RESULTS, "r$s".hashCode(), "${f.optString("n")} : résultats demain", "Le cours peut beaucoup bouger$guess.", s, f.optString("n"))
                    told.put(s, date)
                } catch (e: Net.HttpError) {
                    if (e.code != 404) failed++
                } catch (e: Exception) {
                    failed++
                }
            }
            Data.put(c, "told", told.toString())
            // En cas de panne, on réessaie au prochain passage
            if (failed == 0) Data.put(c, "remindDay", today())
        }

        fun number(x: Double): String =
            NumberFormat.getNumberInstance(Locale.FRANCE).apply { minimumFractionDigits = if (abs(x) < 10) 4 else 2; maximumFractionDigits = minimumFractionDigits }.format(x)

        fun signed(x: Double): String =
            (if (x > 0) "+" else if (x < 0) "−" else "") + String.format(Locale.FRANCE, "%.2f", abs(x))

        private fun notify(c: Context, channel: String, id: Int, title: String, text: String, symbol: String, name: String) {
            val nm = c.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Alertes de prix", NotificationManager.IMPORTANCE_HIGH))
            nm.createNotificationChannel(NotificationChannel(CHANNEL_RESULTS, "Rappels de résultats", NotificationManager.IMPORTANCE_DEFAULT))
            val open = Intent(c, MainActivity::class.java).putExtra("symbol", symbol).putExtra("name", name)
            val pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            nm.notify(
                id,
                Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_notif).setContentTitle(title).setContentText(text)
                    .setContentIntent(pi).setAutoCancel(true).build()
            )
        }
    }
}
