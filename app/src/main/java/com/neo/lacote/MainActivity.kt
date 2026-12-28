package com.neo.lacote

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.util.concurrent.Executors

/** Coquille Android : affiche l'interface (assets/) et lui prête le réseau, le stockage et les notifications. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private val pool = Executors.newFixedThreadPool(6)
    private lateinit var updater: Updater
    private var ready = false
    private var pendingSymbol: Intent? = null
    private var backup: String? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        Data.tidy(this)
        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.bg))
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.addJavascriptInterface(Bridge(), "Native")
        web.webViewClient = object : WebViewClient() {
            // Seules les pages embarquées sont chargées ; les articles s'ouvrent dans le navigateur.
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != HOST) return null
                val name = r.url.path!!.trim('/').ifEmpty { "index.html" }
                val type = when (name.substringAfterLast('.')) {
                    "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; else -> "text/plain"
                }
                return try {
                    WebResourceResponse(type, "utf-8", assets.open(name))
                } catch (e: java.io.IOException) {
                    WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
                }
            }
        }
        updater = Updater(this) { js("onUpdate(${JSONObject.quote(it)})") }
        setContentView(web)
        if (state == null) takeSymbol(intent)
        web.loadUrl("https://$HOST/index.html")
        AlertJob.schedule(this)
    }

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        takeSymbol(i)
        openPending()
    }

    private fun takeSymbol(i: Intent?) { if (i != null && (i.hasExtra("symbol") || i.hasExtra("tab") || i.action == Intent.ACTION_SEND || i.action == Intent.ACTION_VIEW)) pendingSymbol = i }

    private fun openPending() {
        val i = pendingSymbol ?: return
        if (!ready) return
        pendingSymbol = null
        if (i.action == Intent.ACTION_SEND || i.action == Intent.ACTION_VIEW) {
            @Suppress("DEPRECATION")
            val uri = i.data ?: i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            if (uri != null) readFile(uri) else i.getStringExtra(Intent.EXTRA_TEXT)?.let { js("onFile(${JSONObject.quote(it)})") }
            return
        }
        i.getStringExtra("tab")?.let { js("openTab(${JSONObject.quote(it)})"); return }
        val s = JSONObject.quote(i.getStringExtra("symbol"))
        val n = JSONObject.quote(i.getStringExtra("name") ?: "")
        web.evaluateJavascript("openSymbol($s,$n)", null)
    }

    /** Lit un fichier choisi ou partagé et le passe à l'interface, qui vérifie son contenu. */
    private fun readFile(uri: Uri) = pool.execute {
        try {
            require(uri.scheme == "content")
            val bytes = contentResolver.openInputStream(uri)!!.use { it.readNBytesMax(20_000_000) }
            js("onFile(${JSONObject.quote(String(bytes, Charsets.UTF_8))})")
        } catch (e: Exception) { js("toast('Fichier illisible')") }
    }

    private fun java.io.InputStream.readNBytesMax(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16_384)
        while (true) {
            val n = read(buf)
            if (n < 0) return out.toByteArray()
            out.write(buf, 0, n)
            require(out.size() <= max)
        }
    }

    @Deprecated("Suffisant ici")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code == 7 && result == RESULT_OK) data?.data?.let { readFile(it) }
        if (code == 8 && result == RESULT_OK) data?.data?.let { writeBackup(it) }
        if (code == 8) backup = null
    }

    private fun writeBackup(uri: Uri) {
        val text = backup ?: return js("toast('Sauvegarde interrompue. Recommence.')")
        pool.execute {
            try {
                contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.toByteArray()) }
                js("onSaved()")
            } catch (e: Exception) { js("toast('Sauvegarde impossible à cet endroit')") }
        }
    }

    override fun onResume() { super.onResume(); web.onResume() }
    override fun onPause() { web.onPause(); super.onPause() }
    override fun onDestroy() { pool.shutdownNow(); updater.close(); web.destroy(); super.onDestroy() }

    @Deprecated("Suffisant ici")
    override fun onBackPressed() {
        web.evaluateJavascript("goBack()") { if (it != "true") finish() }
    }

    private fun js(code: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(code, null) }

    private fun view(url: String) = runOnUiThread {
        val uri = Uri.parse(url)
        if (uri.scheme != "https" && uri.scheme != "http") return@runOnUiThread
        // Onglet intégré du navigateur (Custom Tab), sans bibliothèque supplémentaire.
        val extras = Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) }
        try { startActivity(Intent(Intent.ACTION_VIEW, uri).putExtras(extras)) } catch (e: Exception) { js("toast('Aucun navigateur trouvé')") }
    }

    inner class Bridge {
        @JavascriptInterface fun ready() = runOnUiThread { ready = true; openPending() }

        @JavascriptInterface fun fetch(id: Int, url: String) = run(id) { Net.get(url) }

        @JavascriptInterface fun fetchCrumb(id: Int, url: String) = run(id) { Net.getWithCrumb(url) }

        private fun run(id: Int, load: () -> String) {
            pool.execute {
                val code = try {
                    "onNet($id,true,${JSONObject.quote(load())})"
                } catch (e: Exception) {
                    "onNet($id,false,${JSONObject.quote(e.message ?: "Erreur")})"
                }
                js(code)
            }
        }

        @JavascriptInterface fun load(key: String): String? = if (key == "botKey") null else Data.text(this@MainActivity, key)

        /** La clé GitHub entre, mais l'interface ne peut pas la relire. */
        @JavascriptInterface fun setBotKey(key: String) = Data.put(this@MainActivity, "botKey", key)

        @JavascriptInterface fun botReady() = !Data.text(this@MainActivity, "botKey").isNullOrEmpty()

        @JavascriptInterface fun fetchBot(id: Int, file: String) = run(id) { Net.bot(file, Data.text(this@MainActivity, "botKey") ?: "") }

        @JavascriptInterface fun save(key: String, value: String) {
            if (key == "fired" || key == "told" || key == "remindDay" || key == "trn" || key == "trnSeen" || key == "botKey") return
            Data.prefs(this@MainActivity, key).edit().putString(key, value).apply()
            if (key == "alerts" || key == "track") AlertJob.schedule(this@MainActivity)
            // L'interface enregistre "track" en dernier : les widgets ont alors tout ce qu'il faut
            if (key == "track") Widgets.redraw(this@MainActivity)
        }

        @JavascriptInterface fun checkAlerts() {
            pool.execute { try { if (AlertJob.check(this@MainActivity)) js("onFired()") } catch (e: Exception) { } }
        }

        @JavascriptInterface fun askNotif() = runOnUiThread {
            if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }

        @Suppress("DEPRECATION")
        @JavascriptInterface fun pickFile() = runOnUiThread {
            val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("text/*", "application/csv", "application/json", "application/vnd.ms-excel", "application/octet-stream"))
            try { startActivityForResult(i, 7) } catch (e: Exception) { js("toast('Aucune appli de fichiers trouvée')") }
        }

        /** Sauvegarde : l'utilisateur choisit où ranger le fichier. */
        @Suppress("DEPRECATION")
        @JavascriptInterface fun saveFile(name: String, text: String) = runOnUiThread {
            backup = text
            val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name)
            try { startActivityForResult(i, 8) } catch (e: Exception) { js("toast('Aucune appli de fichiers trouvée')") }
        }

        /** Relevés Trade Republic, d'où part l'export des transactions. */
        @JavascriptInterface fun tradeRepublicExport() = runOnUiThread {
            val app = "de.traderepublic.app"
            listOfNotNull(Intent(Intent.ACTION_VIEW, Uri.parse("traderepublic://statements/general")).setPackage(app), packageManager.getLaunchIntentForPackage(app))
                .any { try { startActivity(it); true } catch (e: Exception) { false } }
        }

        @JavascriptInterface fun addWidget(kind: String) = runOnUiThread {
            val m = getSystemService(android.appwidget.AppWidgetManager::class.java)
            val k = when (kind) { "index" -> IndexWidget::class.java; "list" -> ListWidget::class.java; else -> WalletWidget::class.java }
            if (!m.isRequestPinAppWidgetSupported || !m.requestPinAppWidget(android.content.ComponentName(this@MainActivity, k), null, null))
                js("toast('Appuie longtemps sur ton écran d\\'accueil, puis Widgets, La Cote')")
        }

        /** Ouvre Trade Republic ; l'achat se fait et se valide là-bas. Le code est aussi copié pour la recherche. */
        @JavascriptInterface fun tradeRepublic(isin: String, text: String) = runOnUiThread {
            getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("La Cote", text))
            val app = "de.traderepublic.app"
            val direct = Intent(Intent.ACTION_VIEW, Uri.parse("traderepublic://instruments/" + Uri.encode(isin))).setPackage(app)
            val tries = listOfNotNull(if (isin.isEmpty()) null else direct, packageManager.getLaunchIntentForPackage(app), Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$app")))
            tries.any { try { startActivity(it); true } catch (e: Exception) { false } }
        }

        @JavascriptInterface fun listening() = TradeListener.allowed(this@MainActivity)

        @JavascriptInterface fun dropTrade(id: String) = TradeListener.drop(this@MainActivity, id)

        /** Ouvre la page d'Android où l'utilisateur donne ou retire l'accès aux notifications. */
        @JavascriptInterface fun allowListening() = runOnUiThread {
            val me = android.content.ComponentName(this@MainActivity, TradeListener::class.java).flattenToString()
            listOfNotNull(
                if (Build.VERSION.SDK_INT >= 30) Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, me) else null,
                Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            ).any { try { startActivity(it); true } catch (e: Exception) { false } }
        }

        /** Fiche de La Cote dans les réglages, pour lever le blocage des applis installées hors Play Store. */
        @JavascriptInterface fun appInfo() = runOnUiThread {
            try { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } catch (e: Exception) { }
        }

        @JavascriptInterface fun version() = packageManager.getPackageInfo(packageName, 0).versionName ?: "0"

        @JavascriptInterface fun install(url: String) {
            pool.execute {
                try { updater.install(url) } catch (e: Exception) { js("onUpdate('Téléchargement impossible. Réessaie plus tard.')") }
            }
        }

        @JavascriptInterface fun open(url: String) = view(url)

        @JavascriptInterface fun share(title: String, url: String) = runOnUiThread {
            val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, "$title\n$url")
            startActivity(Intent.createChooser(i, null))
        }
    }

    companion object { private const val HOST = "lacote.invalid" }
}
