package com.neo.lacote

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import java.net.HttpURLConnection
import java.net.URL

/** Télécharge une nouvelle version depuis GitHub et la confie à l'installateur d'Android. */
class Updater(private val activity: MainActivity, private val say: (String) -> Unit) {
    private val action = "com.neo.lacote.INSTALL"

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    @Suppress("DEPRECATION")
                    val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                    activity.startActivity(ask)
                    say("")
                }
                PackageInstaller.STATUS_SUCCESS -> say("Mise à jour installée")
                PackageInstaller.STATUS_FAILURE_ABORTED -> say("Mise à jour annulée")
                else -> say("Installation refusée par Android")
            }
        }
    }

    init {
        val f = IntentFilter(action)
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, f, Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") activity.registerReceiver(receiver, f)
    }

    fun close() = activity.unregisterReceiver(receiver)

    /** À appeler hors du fil principal. Android refuse tout fichier signé avec une autre clé. */
    fun install(url: String) {
        require(url.startsWith(PREFIX)) { "Adresse refusée" }
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(activity.packageName)
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { session ->
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 15_000
                c.readTimeout = 30_000
                try {
                    if (c.responseCode != 200) throw java.io.IOException("HTTP ${c.responseCode}")
                    val size = c.contentLength.toLong()
                    session.openWrite("lacote", 0, size).use { out ->
                        c.inputStream.use { it.copyTo(out) }
                        session.fsync(out)
                    }
                } finally {
                    c.disconnect()
                }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
                val done = PendingIntent.getBroadcast(activity, id, Intent(action).setPackage(activity.packageName), flags)
                session.commit(done.intentSender)
            }
        } catch (e: Exception) {
            try { installer.abandonSession(id) } catch (x: Exception) { }
            throw e
        }
    }

    companion object { const val PREFIX = "https://github.com/neocpt/lacote/releases/download/" }
}
