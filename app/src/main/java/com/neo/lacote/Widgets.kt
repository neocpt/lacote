package com.neo.lacote

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.concurrent.thread

/** Trois widgets : une courbe d'indice, la liste des valeurs suivies, le portefeuille. */
object Widgets {
    private val KINDS = listOf(IndexWidget::class.java, ListWidget::class.java, WalletWidget::class.java)
    const val REFRESH = "com.neo.lacote.REFRESH"

    private fun ids(c: Context, k: Class<*>) = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, k))
    fun any(c: Context) = KINDS.any { ids(c, it).isNotEmpty() }

    fun redraw(c: Context) {
        val m = AppWidgetManager.getInstance(c)
        for (k in KINDS) for (id in ids(c, k)) {
            m.updateAppWidget(id, when (k) {
                IndexWidget::class.java -> index(c)
                ListWidget::class.java -> list(c, id)
                else -> wallet(c)
            })
            @Suppress("DEPRECATION")
            if (k == ListWidget::class.java) m.notifyAppWidgetViewDataChanged(id, R.id.list)
        }
    }

    fun open(c: Context, code: Int, fill: Intent.() -> Unit, mutable: Boolean = false): PendingIntent {
        val kind = if (!mutable) PendingIntent.FLAG_IMMUTABLE else if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getActivity(c, code, Intent(c, MainActivity::class.java).apply(fill), kind or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun refreshIntent(c: Context) = PendingIntent.getBroadcast(
        c, 90, Intent(c, IndexWidget::class.java).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    fun move(q: JSONObject?): Double? {
        val p = q?.optDouble("p") ?: return null
        val prev = q.optDouble("prev")
        return if (p.isNaN() || prev.isNaN() || prev == 0.0) null else (p / prev - 1) * 100
    }

    /** Même règle que Core.isOpen : fermé = le cours affiché ne bouge plus. */
    fun shut(q: JSONObject?): Boolean {
        val t = q?.optLong("t") ?: 0
        if (q == null || t == 0L || q.optString("type") == "CRYPTOCURRENCY") return false
        val now = System.currentTimeMillis() / 1000
        val start = q.optLong("start")
        return !(now >= start && now < q.optLong("end") + 1200 && (t >= start || now < start + 2700))
    }

    fun tint(c: Context, x: Double?) = c.getColor(if (x == null || x == 0.0) R.color.w_mute else if (x > 0) R.color.w_up else R.color.w_down)

    fun percent(x: Double?) = if (x == null) "" else AlertJob.signed(x) + " %"

    /** Petite courbe du jour, avec la clôture de la veille en pointillés. */
    fun chart(c: Context, q: JSONObject?, w: Int, h: Int, stroke: Float): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val pts = q?.optJSONArray("pts") ?: return b
        if (pts.length() < 2) return b
        val v = (0 until pts.length()).map { pts.getJSONArray(it).getDouble(1) }
        val prev = q.optDouble("prev")
        val all = if (prev.isNaN()) v else v + prev
        val lo = all.min()
        val span = (all.max() - lo).takeIf { it > 0 } ?: 1.0
        val y = { x: Double -> (stroke + (h - 2 * stroke) * (1 - (x - lo) / span)).toFloat() }
        val canvas = Canvas(b)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
        if (!prev.isNaN()) {
            paint.color = c.getColor(R.color.w_mute)
            paint.strokeWidth = stroke / 2
            paint.pathEffect = DashPathEffect(floatArrayOf(stroke, stroke * 2), 0f)
            canvas.drawLine(0f, y(prev), w.toFloat(), y(prev), paint)
            paint.pathEffect = null
        }
        val path = Path()
        v.forEachIndexed { i, x ->
            val px = stroke + (w - 2 * stroke) * i / (v.size - 1)
            if (i == 0) path.moveTo(px, y(x)) else path.lineTo(px, y(x))
        }
        paint.color = tint(c, move(q))
        paint.strokeWidth = stroke
        canvas.drawPath(path, paint)
        return b
    }

    fun row(c: Context, w: JSONObject?, q: JSONObject?) = RemoteViews(c.packageName, R.layout.w_row).apply {
        if (w == null) return@apply
        setTextViewText(R.id.name, w.optString("n"))
        setViewVisibility(R.id.shut, if (shut(q)) View.VISIBLE else View.GONE)
        setTextViewText(R.id.price, q?.let { AlertJob.number(it.optDouble("p")) } ?: "–")
        setTextViewText(R.id.pct, percent(move(q)))
        setTextColor(R.id.pct, tint(c, move(q)))
        setImageViewBitmap(R.id.chart, chart(c, q, 180, 72, 5f))
        setOnClickFillInIntent(R.id.row, Intent().putExtra("symbol", w.getString("s")).putExtra("name", w.optString("n")))
    }

    private fun time(q: JSONObject?): String {
        val t = q?.optLong("t") ?: 0
        if (t == 0L) return ""
        val d = Instant.ofEpochSecond(t).atZone(ZoneId.systemDefault())
        return d.format(DateTimeFormatter.ofPattern(if (d.toLocalDate() == java.time.LocalDate.now()) "HH:mm" else "dd/MM"))
    }

    fun index(c: Context): RemoteViews {
        val hero = Data.obj(c, "track").optJSONObject("hero") ?: JSONObject().put("s", "^FCHI").put("n", "CAC 40")
        val s = hero.getString("s")
        val q = Data.obj(c, "quotes").optJSONObject(s)
        return RemoteViews(c.packageName, R.layout.w_index).apply {
            setTextViewText(R.id.name, hero.optString("n"))
            setTextViewText(R.id.time, if (shut(q)) "Fermé, " + time(q) else time(q))
            setTextViewText(R.id.price, q?.let { AlertJob.number(it.optDouble("p")) } ?: "–")
            setTextViewText(R.id.pct, percent(move(q)))
            setTextColor(R.id.pct, tint(c, move(q)))
            setImageViewBitmap(R.id.chart, chart(c, q, 560, 160, 7f))
            setOnClickPendingIntent(android.R.id.background, open(c, 91, { putExtra("symbol", s).putExtra("name", hero.optString("n")) }))
        }
    }

    fun list(c: Context, id: Int) = RemoteViews(c.packageName, R.layout.w_list).apply {
        val adapter = Intent(c, ListService::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
        adapter.data = Uri.parse(adapter.toUri(Intent.URI_INTENT_SCHEME))
        @Suppress("DEPRECATION")
        setRemoteAdapter(R.id.list, adapter)
        setEmptyView(R.id.list, R.id.empty)
        setPendingIntentTemplate(R.id.list, open(c, 92, { action = "row" }, mutable = true))
        setOnClickPendingIntent(R.id.title, open(c, 93, { putExtra("tab", "watch") }))
        setOnClickPendingIntent(R.id.empty, open(c, 93, { putExtra("tab", "watch") }))
        setOnClickPendingIntent(R.id.refresh, refreshIntent(c))
    }

    /** Comme Core.before : les parts achetées depuis la dernière séance comptent à leur prix d'achat. */
    private fun before(p: JSONObject, q: JSONObject, old: Double): Double {
        val buys = p.optJSONArray("buys") ?: return old
        val t = q.optLong("t")
        val day = (if (t > 0) Instant.ofEpochSecond(t) else Instant.now()).atZone(ZoneId.systemDefault()).toLocalDate().toString()
        var n = 0.0; var paid = 0.0
        for (i in 0 until buys.length()) {
            val b = buys.getJSONArray(i)
            if (b.getString(0) >= day) { n += b.getDouble(1); paid += b.getDouble(2) }
        }
        val held = p.getDouble("q")
        val k = if (n > held) held / n else 1.0
        return if (held <= 0) old else old * (held - n * k) / held + paid * k
    }

    fun wallet(c: Context): RemoteViews {
        val quotes = Data.obj(c, "quotes")
        val exchange = Data.obj(c, "ls")
        val hide = Data.obj(c, "conf").optBoolean("hide")
        var value = 0.0; var before = 0.0; var cost = 0.0; var costNow = 0.0; var count = 0; var closed = 0
        for (p in Data.list(c, "pos")) {
            val q = quotes.optJSONObject(p.optString("s")) ?: continue
            val fx = p.optString("fx")
            val rate = if (fx.isEmpty()) 1.0 else quotes.optJSONObject(fx)?.optDouble("p") ?: continue
            val unit = p.getDouble("q") / rate / p.optDouble("k", 1.0)
            val base = q.optDouble("p")
            if (base.isNaN() || unit.isNaN()) continue
            // Même règle que Core.onExchange : le cours de Trade Republic, sauf s'il est trop vieux ou trop loin
            val l = exchange.optJSONObject(p.optString("s"))?.takeIf {
                val x = it.optDouble("p") * p.getDouble("q") / (unit * base)
                q.optString("type") != "CRYPTOCURRENCY" && it.optLong("t") >= q.optLong("t") - 3600 && x > .7 && x < 1.3
            }
            val from = l ?: q
            val n = if (l != null) p.getDouble("q") else unit
            val price = from.optDouble("p")
            val prev = from.optDouble("prev").takeIf { !it.isNaN() } ?: price
            value += n * price; before += before(p, from, n * prev); count++
            if (shut(from)) closed++
            if (p.getDouble("cost") > 0) { cost += p.getDouble("cost"); costNow += n * price }
        }
        val day = if (before > 0) (value / before - 1) * 100 else null
        val gain = if (cost > 0) (costNow / cost - 1) * 100 else null
        val euro = { x: Double -> AlertJob.signed(x) + " €" }
        return RemoteViews(c.packageName, R.layout.w_wallet).apply {
            val empty = count == 0
            setTextViewText(R.id.title, if (!empty && closed == count) "Portefeuille, marché fermé" else "Mon portefeuille")
            setTextViewText(R.id.price, if (empty) "À remplir" else if (hide) percent(gain).ifEmpty { "–" } else java.text.NumberFormat.getNumberInstance(java.util.Locale.FRANCE).apply { minimumFractionDigits = 2; maximumFractionDigits = 2 }.format(value) + " €")
            setTextViewText(R.id.day, if (empty) "Touche pour ajouter tes achats" else "Aujourd'hui " + (if (hide) "" else euro(value - before) + "  ") + percent(day))
            setTextColor(R.id.day, tint(c, if (empty) null else day))
            setViewVisibility(R.id.gain, if (empty || gain == null) View.GONE else View.VISIBLE)
            setTextViewText(R.id.gain, "Au total " + (if (hide) "" else euro(costNow - cost) + "  ") + percent(gain))
            setTextColor(R.id.gain, tint(c, gain))
            setOnClickPendingIntent(android.R.id.background, open(c, 94, { putExtra("tab", "wallet") }))
        }
    }
}

open class BaseWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) { Widgets.redraw(c); AlertJob.schedule(c); load(c) }
    override fun onDisabled(c: Context) = AlertJob.schedule(c)
    override fun onReceive(c: Context, i: Intent) { if (i.action == Widgets.REFRESH) load(c) else super.onReceive(c, i) }

    private fun load(c: Context) {
        val wait = goAsync() ?: return
        thread {
            try {
                Data.refresh(c, Data.tracked(c).ifEmpty { listOf("^FCHI") })
                Data.exchange(c)
                Widgets.redraw(c)
            } catch (e: Exception) { /* les derniers cours restent affichés */ } finally { wait.finish() }
        }
    }
}
class IndexWidget : BaseWidget()
class ListWidget : BaseWidget()
class WalletWidget : BaseWidget()

class ListService : RemoteViewsService() {
    override fun onGetViewFactory(i: Intent) = object : RemoteViewsFactory {
        private var rows = emptyList<JSONObject>()
        private var quotes = JSONObject()
        override fun onCreate() {}
        override fun onDestroy() {}
        override fun onDataSetChanged() { rows = Data.list(this@ListService, "watch"); quotes = Data.obj(this@ListService, "quotes") }
        override fun getCount() = rows.size
        override fun getViewAt(n: Int) = Widgets.row(this@ListService, rows.getOrNull(n), quotes.optJSONObject(rows.getOrNull(n)?.optString("s") ?: ""))
        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount() = 1
        override fun getItemId(n: Int) = n.toLong()
        override fun hasStableIds() = false
    }
}
