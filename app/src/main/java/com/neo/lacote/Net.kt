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

    class HttpError(val code: Int) : Exception("HTTP $code")

    private fun once(address: String): String {
        val c = URL(address).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10_000
            c.readTimeout = 15_000
            c.setRequestProperty("User-Agent", UA)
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
