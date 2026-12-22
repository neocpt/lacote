package com.neo.lacote

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.File
import kotlin.concurrent.thread

/** Essai seulement : remplit de fausses données, lance la vérification et dessine les widgets dans un fichier. */
class EssaiActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val out = StringBuilder()
        thread {
            try {
                Data.put(this, "watch", """[{"s":"AIR.PA","n":"Airbus"},{"s":"MC.PA","n":"LVMH"},{"s":"NVDA","n":"Nvidia"},{"s":"CW8.PA","n":"Amundi MSCI World Swap UCITS ETF"}]""")
                Data.put(this, "pos", """[{"s":"AIR.PA","q":4,"cost":763.84,"fx":"","k":1},{"s":"NVDA","q":10,"cost":1501,"fx":"EURUSD=X","k":1}]""")
                Data.put(this, "track", """{"syms":["^FCHI","AIR.PA","MC.PA","NVDA","CW8.PA","EURUSD=X"],"hero":{"s":"^FCHI","n":"CAC 40"},"remind":[{"s":"AIR.PA","n":"Airbus"}]}""")
                Data.put(this, "alerts", """[{"id":"a","s":"NVDA","n":"Nvidia","c":"USD","p":0.5,"op":"%"},{"id":"b","s":"AIR.PA","n":"Airbus","c":"EUR","p":90,"op":"%"},{"id":"c","s":"AIR.PA","n":"Airbus","c":"EUR","p":1,"op":">"}]""")
                listOf("fired", "told", "remindDay", "quotes").forEach { Data.prefs(this, it).edit().remove(it).commit() }
                listOf("trn", "trnSeen", "tx", "alias").forEach { Data.prefs(this, it).edit().remove(it).commit() }
                val now = System.currentTimeMillis()
                val kept = listOf(
                    TradeListener.keep(this, "k", now, "Airbus", "Ton ordre d'achat de 2 actions a été exécuté à 207,40 €"),
                    TradeListener.keep(this, "k", now + 1000, "Airbus", "Ton ordre d'achat de 2 actions a été exécuté à 207,40 €"),
                    TradeListener.keep(this, "k2", now, "Plan d'épargne exécuté", "50 € investis dans Amundi MSCI World"),
                    TradeListener.keep(this, "k3", now, "Paiement par carte", "Achat de 3,20 € au café"))
                out.append("kept=$kept allowed=${TradeListener.allowed(this)}\n")
                Data.refresh(this, Data.tracked(this))
                AlertJob.run(this)
                out.append("fired=${Data.text(this, "fired")}\nremindDay=${Data.text(this, "remindDay")}\n")
                runOnUiThread {
                    try {
                        val q = Data.obj(this, "quotes")
                        draw("w1", Widgets.index(this), 200, 130)
                        draw("w3", Widgets.wallet(this), 200, 130)
                        draw("w4", Widgets.list(this, 1), 320, 130)
                        val rows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                        Data.list(this, "watch").forEach { w -> rows.addView(Widgets.row(this, w, q.optJSONObject(w.getString("s"))).apply(this, rows)) }
                        save("w2", rows, 320, 210)
                        out.append("OK")
                    } catch (e: Exception) { out.append(e.stackTraceToString()) }
                    File(filesDir, "essai.txt").writeText(out.toString())
                }
            } catch (e: Exception) { File(filesDir, "essai.txt").writeText(out.toString() + e.stackTraceToString()) }
        }
    }

    private fun draw(name: String, v: RemoteViews, w: Int, h: Int) = FrameLayout(this).let { it.addView(v.apply(this, it)); save(name, it, w, h) }

    private fun save(name: String, v: View, w: Int, h: Int) {
        val d = resources.displayMetrics.density
        val pw = (w * d).toInt(); val ph = (h * d).toInt()
        v.measure(View.MeasureSpec.makeMeasureSpec(pw, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(ph, View.MeasureSpec.EXACTLY))
        v.layout(0, 0, pw, ph)
        val b = Bitmap.createBitmap(pw, ph, Bitmap.Config.ARGB_8888)
        v.draw(Canvas(b).apply { drawColor(getColor(if (name == "w2") R.color.w_bg else R.color.w_line)) })
        File(filesDir, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
