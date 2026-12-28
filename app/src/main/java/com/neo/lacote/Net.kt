package com.neo.lacote

import java.net.HttpURLConnection
import java.net.URL

/** Téléchargement simple avec réessais ; bascule sur le serveur de secours de Yahoo. */
object Net {
    private const val UA = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36"
    private const val MAX_BYTES = 6_000_000

    fun get(address: String): String {
        require(address.startsWith("https://")) { "Adresse refusée" }
        var last: Exception = IllegalStateException("Échec")
        for (attempt in 0..2) {
            val url = if (attempt % 2 == 1) address.replace("https://query1.", "https://query2.") else address
            try {
                return once(url)
            } catch (e: HttpError) {
                last = e
                // Insister auprès de Google après un refus prolonge le blocage
                if ((e.code != 429 && e.code < 500) || "news.google.com" in address) throw e
            } catch (e: java.io.IOException) {
                last = e
            }
            if (attempt < 2) Thread.sleep(700L * (attempt + 1))
        }
        throw last
    }

    private var cookie = ""
    private var crumb = ""

    /** Les avis d'analystes de Yahoo demandent un cookie anonyme et son jeton de session. */
    @Synchronized
    fun getWithCrumb(address: String): String {
        require(address.startsWith("https://query1.finance.yahoo.com/")) { "Adresse refusée" }
        for (attempt in 0..1) {
            if (crumb.isEmpty()) openSession()
            try {
                return once("$address&crumb=" + java.net.URLEncoder.encode(crumb, "UTF-8"), cookie)
            } catch (e: HttpError) {
                if (e.code != 401 || attempt == 1) throw e
                crumb = ""
            }
        }
        throw IllegalStateException()
    }

    private fun openSession() {
        val c = URL("https://fc.yahoo.com/").openConnection() as HttpURLConnection
        c.connectTimeout = 10_000
        c.readTimeout = 10_000
        c.setRequestProperty("User-Agent", UA)
        c.responseCode
        cookie = c.headerFields.filterKeys { it.equals("Set-Cookie", true) }.values.flatten().joinToString("; ") { it.substringBefore(';') }
        c.disconnect()
        crumb = once("https://query1.finance.yahoo.com/v1/test/getcrumb", cookie)
    }

    /** Comptes virtuels du bot, dans un dépôt privé. La clé ne part que vers ce dossier de l'API de GitHub. */
    fun bot(file: String, key: String): String {
        require(Regex("[a-z0-9_]+/(portfolio|orders)\\.json").matches(file)) { "Fichier refusé" }
        return once("https://api.github.com/repos/neocpt/bot-trading/contents/journal/$file?ref=master", key = key)
    }

    class HttpError(val code: Int) : Exception("HTTP $code")

    private fun once(address: String, cookie: String = "", key: String = ""): String {
        val c = URL(address).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10_000
            c.readTimeout = 15_000
            c.setRequestProperty("User-Agent", UA)
            if (key.isNotEmpty()) {
                c.instanceFollowRedirects = false
                c.setRequestProperty("Authorization", "Bearer $key")
                c.setRequestProperty("Accept", "application/vnd.github.raw+json")
            }
            if (cookie.isNotEmpty()) c.setRequestProperty("Cookie", cookie)
            if (c.responseCode != 200) throw HttpError(c.responseCode)
            val out = java.io.ByteArrayOutputStream()
            c.inputStream.use { input ->
                val buf = ByteArray(16_384)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > MAX_BYTES) throw java.io.IOException("Réponse trop grosse")
                }
            }
            val bytes = out.toByteArray()
            // Encodage : en-tête HTTP, sinon première ligne du XML, sinon UTF-8.
            val head = (c.contentType ?: "") + " " + String(bytes, 0, minOf(200, bytes.size), Charsets.ISO_8859_1)
            val name = Regex("(?:charset|encoding)=[\"']?([\\w-]+)", RegexOption.IGNORE_CASE).find(head)?.groupValues?.get(1)
            val cs = try { charset(name ?: "UTF-8") } catch (e: Exception) { Charsets.UTF_8 }
            return String(bytes, cs)
        } finally {
            c.disconnect()
        }
    }
}
