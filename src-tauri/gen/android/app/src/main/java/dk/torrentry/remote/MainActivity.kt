package dk.torrentry.remote

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.core.view.WindowCompat
import java.io.ByteArrayOutputStream
import java.io.File

// Delte magnet-links og .torrent-filer lægges i <cacheDir>/opened, som Rusts take_opened tømmer
class MainActivity : TauriActivity() {
  private var web: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // En hentet opdatering er installeret eller opgivet, når appen starter igen
    if (savedInstanceState == null) File(cacheDir, "update").deleteRecursively()
    // Ikke igen, når aktiviteten genskabes eller startes fra "seneste apps"
    if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) handle(intent)
  }

  // Brugerfladen kalder window.TorrentryUpdate.install(), når Rusts download_update har hentet APK'en
  override fun onWebViewCreate(webView: WebView) {
    web = webView
    webView.addJavascriptInterface(Updater(), "TorrentryUpdate")
    webView.addJavascriptInterface(Ui(), "TorrentryUi")
  }

  // theme.js: mørke ikoner i status- og navigationslinjen, når temaet er lyst
  inner class Ui {
    @JavascriptInterface
    fun setLightBars(light: Boolean) = runOnUiThread {
      WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = light
        isAppearanceLightNavigationBars = light
      }
    }
  }

  // Kan kun én ting: åbne Androids installer på <cacheDir>/update/update.apk.
  // Android installerer den kun, hvis den er signeret med samme nøgle som appen.
  inner class Updater {
    @JavascriptInterface
    fun install(): Boolean {
      val apk = File(cacheDir, "update/update.apk")
      if (!apk.isFile) return false
      val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.update", apk)
      val i = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      runOnUiThread { startActivity(i) }
      return true
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    handle(intent)
  }

  private fun handle(intent: Intent) {
    val uri = when (intent.action) {
      Intent.ACTION_VIEW -> intent.data
      Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
      else -> null
    } ?: return
    // Læses uden for hovedtråden: en fil fra fx en sky-app kan være længe om at komme
    Thread {
      try {
        val stamp = System.currentTimeMillis()
        // Kun content:// læses: file:// ville lade andre apps få os til at uploade vores egne private filer
        when (uri.scheme) {
          "magnet" -> save("$stamp.magnet", uri.toString().toByteArray())
          // ... og aldrig fra vores egne providere
          "content" -> if (uri.authority?.startsWith(packageName) != true) save("$stamp-${torrentName(uri)}", readLimited(uri) ?: return@Thread)
        }
        // Brugerfladen henter den med take_opened (app.js onOpened)
        runOnUiThread { web?.evaluateJavascript("dispatchEvent(new Event('torrentry-opened'))", null) }
      } catch (e: Exception) {
        Log.w("Torrentry", "Delt fil kunne ikke læses: ${e.javaClass.simpleName}")
      }
    }.start()
  }

  private fun torrentName(uri: Uri): String {
    val n = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    } ?: uri.lastPathSegment ?: "file"
    val safe = n.substringAfterLast('/')
    // drain_opened læser kun filer, der ender på .torrent
    return if (safe.endsWith(".torrent")) safe else "$safe.torrent"
  }

  // Samme grænse som addFiles: tomme filer og filer over 30 MB afvises
  private fun readLimited(uri: Uri): ByteArray? {
    val out = ByteArrayOutputStream()
    contentResolver.openInputStream(uri)?.use { s ->
      val buf = ByteArray(65536)
      while (out.size() <= LIMIT) {
        val r = s.read(buf)
        if (r < 0) break
        out.write(buf, 0, r)
      }
    } ?: return null
    return if (out.size() == 0 || out.size() > LIMIT) null else out.toByteArray()
  }

  // Skrives under et midlertidigt navn og omdøbes, så Rust aldrig læser en halv fil
  private fun save(name: String, data: ByteArray) {
    val dir = File(cacheDir, "opened").apply { mkdirs() }
    val tmp = File(dir, "$name.part")
    tmp.writeBytes(data)
    tmp.renameTo(File(dir, name))
  }

  companion object {
    private const val LIMIT = 30_000_000
  }
}
