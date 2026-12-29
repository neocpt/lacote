package com.neo.lacote

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset

/** Stockage partagé entre l'interface, les alertes et les widgets. */
object Data {
    /** Le portefeuille est dans un fichier à part, exclu des sauvegardes en ligne d'Android. */
    private val PRIVATE = setOf("tx", "pos", "trn", "trnSeen", "trnRaw", "alias", "symOf", "track", "quotes", "isin", "bot", "botKey", "ls", "cash")

    /** Rangés avec le reste jusqu'à la version 10 : ils disaient à la sauvegarde en ligne quelles actions sont détenues. */
    private val MOVED = setOf("symOf", "track", "quotes", "isin")

    /** Les cours passés, plus lourds, sont à part eux aussi : "lacote" et "portefeuille" sont réécrits chaque minute. */
    fun prefs(c: Context, key: String): SharedPreferences =
        c.getSharedPreferences(if (key == "hist") "historique" else if (key in PRIVATE) "portefeuille" else "lacote", Context.MODE_PRIVATE)

    fun text(c: Context, key: String): String? = prefs(c, key).getString(key, null) ?: if (key in MOVED) move(c, key) else null

    /** À l'ouverture, avant que l'interface n'enregistre quoi que ce soit : vide l'ancien emplacement. */
    fun tidy(c: Context) = MOVED.forEach { text(c, it) }

    @Synchronized
    private fun move(c: Context, key: String): String? {
        val old = c.getSharedPreferences("lacote", Context.MODE_PRIVATE)
        val v = old.getString(key, null) ?: return null
        if (prefs(c, key).edit().putString(key, v).commit()) old.edit().remove(key).commit()
        return v
    }
    fun obj(c: Context, key: String) = try { JSONObject(text(c, key) ?: "{}") } catch (e: Exception) { JSONObject() }
    fun list(c: Context, key: String): List<JSONObject> = try {
        JSONArray(text(c, key) ?: "[]").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    } catch (e: Exception) { emptyList() }

    fun put(c: Context, key: String, value: String) { prefs(c, key).edit().putString(key, value).commit() }

    /** Symboles suivis, portefeuille, indice principal et taux de change (liste préparée par l'interface). */
    fun tracked(c: Context): List<String> {
        val a = obj(c, "track").optJSONArray("syms") ?: return emptyList()
        return (0 until a.length()).map { a.getString(it) }
    }

    /** Télécharge les cours et les ajoute à ceux déjà enregistrés. */
    @Synchronized
    fun refresh(c: Context, symbols: Collection<String>): JSONObject {
        val fresh = HashMap<String, JSONObject>()
        symbols.distinct().chunked(20).forEach { group ->
            val q = URLEncoder.encode(group.joinToString(","), "UTF-8")
            val res = JSONObject(Net.get("https://query1.finance.yahoo.com/v7/finance/spark?range=1d&interval=15m&symbols=$q"))
                .getJSONObject("spark").optJSONArray("result") ?: return@forEach
            for (i in 0 until res.length()) {
                val r = res.getJSONObject(i)
                val body = r.optJSONArray("response")?.optJSONObject(0) ?: continue
                fresh[r.getString("symbol")] = body
            }
        }
        val quotes = obj(c, "quotes")
        for ((s, body) in fresh) {
            val m = body.optJSONObject("meta") ?: continue
            if (m.optDouble("regularMarketPrice").isNaN()) continue
            val o = quotes.optJSONObject(s) ?: JSONObject().put("s", s).put("n", m.optString("longName", m.optString("shortName", s)))
                .put("ex", m.optString("fullExchangeName")).put("type", m.optString("instrumentType"))
            o.put("p", m.getDouble("regularMarketPrice")).put("c", m.optString("currency")).put("t", m.optLong("regularMarketTime"))
            m.optDouble("chartPreviousClose").let { if (!it.isNaN()) o.put("prev", it) }
            m.optDouble("regularMarketDayLow").let { if (!it.isNaN()) o.put("lo", it) }
            m.optDouble("regularMarketDayHigh").let { if (!it.isNaN()) o.put("hi", it) }
            m.optJSONObject("currentTradingPeriod")?.optJSONObject("regular")?.let { o.put("start", it.optLong("start")).put("end", it.optLong("end")) }
            val ts = body.optJSONArray("timestamp")
            val close = body.optJSONObject("indicators")?.optJSONArray("quote")?.optJSONObject(0)?.optJSONArray("close")
            val pts = JSONArray()
            if (ts != null && close != null) for (i in 0 until minOf(ts.length(), close.length())) {
                val v = close.optDouble(i)
                if (!v.isNaN()) pts.put(JSONArray().put(ts.getLong(i)).put(v))
            }
            o.put("pts", pts)
            quotes.put(s, o)
        }
        if (fresh.isNotEmpty()) put(c, "quotes", quotes.toString())
        return quotes
    }

    /** Actions détenues : cours de LS Exchange, la bourse de Trade Republic, en euros. Même lecture que Core.exchange. */
    @Synchronized
    fun exchange(c: Context) {
        val all = obj(c, "ls")
        for (p in list(c, "pos")) {
            val l = all.optJSONObject(p.optString("s")) ?: continue
            val id = l.optLong("id")
            if (id == 0L) continue
            try {
                val r = JSONObject(Net.get("https://www.ls-tc.de/_rpc/json/instrument/chart/dataForInstrument?instrumentId=$id&marketId=1&quotetype=mid&series=intraday&localeId=2"))
                val a = r.getJSONObject("series").getJSONObject("intraday").getJSONArray("data")
                if (a.length() == 0) continue
                val last = a.getJSONArray(a.length() - 1)
                val wall = LocalDateTime.ofEpochSecond(last.getLong(0) / 1000, 0, ZoneOffset.UTC)
                val berlin = ZoneId.of("Europe/Berlin")
                val day = wall.toLocalDate().atStartOfDay(berlin).toEpochSecond()
                l.put("p", last.getDouble(1)).put("t", wall.atZone(berlin).toEpochSecond()).put("day", day)
                    .put("start", day + 27000).put("end", day + 81600).put("pts", JSONArray()).put("prev", JSONObject.NULL)
                val lines = r.optJSONObject("info")?.optJSONArray("plotlines")
                if (lines != null) for (i in 0 until lines.length()) lines.getJSONObject(i).let { if (it.optString("id") == "previousDay") l.put("prev", it.getDouble("value")) }
            } catch (e: Exception) { break } // les cours habituels prennent le relais
        }
        put(c, "ls", all.toString())
    }
}
