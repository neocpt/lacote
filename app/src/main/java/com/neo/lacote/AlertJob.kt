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
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.text.NumberFormat
import java.util.Locale
import kotlin.concurrent.thread

/** Vérifie les alertes de prix toutes les 15 minutes environ, même appli fermée. */
class AlertJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread {
            val ok = try { check(this); true } catch (e: Exception) { false }
            jobFinished(params, !ok)
        }
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val JOB_ID = 1
        private const val CHANNEL = "alertes"

        fun prefs(c: Context) = c.getSharedPreferences("lacote", Context.MODE_PRIVATE)!!

        /** Planifie la vérification s'il reste des alertes actives, l'arrête sinon. */
        fun schedule(c: Context) {
            val js = c.getSystemService(JobScheduler::class.java)
            if (pending(c).isEmpty()) { js.cancel(JOB_ID); return }
            if (js.getPendingJob(JOB_ID) != null) return
            js.schedule(
                JobInfo.Builder(JOB_ID, ComponentName(c, AlertJob::class.java))
                    .setPeriodic(15 * 60_000L)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build()
            )
        }

        private fun fired(c: Context) = JSONObject(prefs(c).getString("fired", null) ?: "{}")

        private fun pending(c: Context): List<JSONObject> {
            val all = JSONArray(prefs(c).getString("alerts", null) ?: "[]")
            val done = fired(c)
            return (0 until all.length()).map { all.getJSONObject(it) }.filter { !done.has(it.getString("id")) }
        }

        @Synchronized
        fun check(c: Context): Boolean {
            val list = pending(c)
            if (list.isEmpty()) return false
            val prices = HashMap<String, Double>()
            list.map { it.getString("s") }.distinct().chunked(20).forEach { group ->
                val q = URLEncoder.encode(group.joinToString(","), "UTF-8")
                val body = Net.get("https://query1.finance.yahoo.com/v7/finance/spark?range=1d&interval=15m&symbols=$q")
                val res = JSONObject(body).getJSONObject("spark").getJSONArray("result")
                for (i in 0 until res.length()) {
                    val r = res.getJSONObject(i)
                    val p = r.getJSONArray("response").getJSONObject(0).getJSONObject("meta").optDouble("regularMarketPrice")
                    if (!p.isNaN()) prices[r.getString("symbol")] = p
                }
            }
            // Relecture : une alerte a pu être supprimée pendant le téléchargement.
            val still = pending(c)
            val done = fired(c)
            var any = false
            for (a in still) {
                val p = prices[a.getString("s")] ?: continue
                val target = a.getDouble("p")
                val hit = if (a.getString("op") == ">") p >= target else p <= target
                if (!hit) continue
                done.put(a.getString("id"), JSONObject().put("p", p).put("t", System.currentTimeMillis()))
                notify(c, a, p)
                any = true
            }
            if (any) prefs(c).edit().putString("fired", done.toString()).commit()
            return any
        }

        private fun notify(c: Context, a: JSONObject, price: Double) {
            val nm = c.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Alertes de prix", NotificationManager.IMPORTANCE_HIGH))
            val nf = NumberFormat.getNumberInstance(Locale.FRANCE).apply { maximumFractionDigits = if (price < 10) 4 else 2 }
            val cur = a.optString("c")
            val word = if (a.getString("op") == ">") "au-dessus de" else "en dessous de"
            val code = a.getString("id").hashCode()
            val open = Intent(c, MainActivity::class.java).putExtra("symbol", a.getString("s")).putExtra("name", a.optString("n"))
            val pi = PendingIntent.getActivity(c, code, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            nm.notify(
                code,
                Notification.Builder(c, CHANNEL)
                    .setSmallIcon(R.drawable.ic_notif)
                    .setContentTitle("${a.optString("n")} : ${nf.format(price)} $cur")
                    .setContentText("Passé $word ${nf.format(a.getDouble("p"))} $cur")
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .build()
            )
        }
    }
}
