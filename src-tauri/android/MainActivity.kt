package app.hypen.writer

import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

/**
 * HyPen's Android activity. Replaces the generated one (the build workflow copies it in).
 *
 * 1. Edge to edge, but the page is padded by the status bar, navigation bar and display cutout,
 *    and the bars are tinted to match the app (window.HyPenNative.setBars).
 * 2. The keyboard (IME) is part of the window insets, so the web view shrinks above it. The height is also sent
 *    to the page (window.__setNativeKb) as a fallback.
 * 3. Back button: asks the page to close the top-most sheet or go back one screen (window.__hypenBack).
 *    Only when the page has nothing to go back to does a second press within 2 seconds exit.
 * 4. window.HyPenNative.saveFile(name, mime, base64) writes into Downloads/HyPen.
 * 5. window.HyPenNative.installApk(url, token) downloads an update (reporting window.__updateProgress / __updateDone)
 *    and opens Android's installer. The build workflow adds the install permission and a FileProvider to the manifest.
 */
class MainActivity : TauriActivity() {

    private var web: WebView? = null
    private var lastBackAt = 0L
    private var lastKb = -1
    private var pendingApk: File? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        applyBars(if (night) Color.BLACK else Color.WHITE, !night)

        // One source of truth: window insets. The padding includes the on-screen keyboard (IME), so the web view
        // itself shrinks above it and the page's own layout (sheets, chat composer) fits without any guessing.
        // The keyboard height is also sent to the page as a fallback for devices that report it late.
        val content = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, maxOf(b.bottom, ime.bottom))
            val kbPx = if (insets.isVisible(WindowInsetsCompat.Type.ime())) maxOf(0, ime.bottom - b.bottom) else 0
            if (kbPx != lastKb) {
                lastKb = kbPx
                val css = Math.round(kbPx / resources.displayMetrics.density)
                web?.evaluateJavascript("window.__setNativeKb && window.__setNativeKb($css)", null)
            }
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val w = web
                if (w == null) { exitApp(); return }
                w.evaluateJavascript("(function(){try{return window.__hypenBack?window.__hypenBack():false}catch(e){return false}})()") { r ->
                    if (r == "true") return@evaluateJavascript
                    val now = System.currentTimeMillis()
                    if (now - lastBackAt < 2000) exitApp()
                    else {
                        lastBackAt = now
                        Toast.makeText(this@MainActivity, "Press back again to exit", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        })
    }

    private fun exitApp() { finish() }

    private fun js(code: String) { runOnUiThread { web?.evaluateJavascript(code, null) } }

    /** Back from the "install unknown apps" screen: carry on with the update that was waiting. */
    override fun onResume() {
        super.onResume()
        val f = pendingApk ?: return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
            pendingApk = null
            installFile(f)
        }
    }

    private fun installFile(f: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingApk = f
            runOnUiThread {
                startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            js("window.__updateDone && window.__updateDone('permission', '')")
            return
        }
        val uri = FileProvider.getUriForFile(this, "$packageName.updates", f)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        runOnUiThread { startActivity(intent) }
        js("window.__updateDone && window.__updateDone('installing', '')")
    }

    /** Download with manual redirects: GitHub sends the file from another host, which must not get the token. */
    private fun downloadAndInstall(url: String, token: String) {
        try {
            var target = url
            var hops = 0
            var conn: HttpURLConnection
            while (true) {
                conn = URL(target).openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 20000
                conn.readTimeout = 30000
                conn.setRequestProperty("User-Agent", "HyPen")
                conn.setRequestProperty("Accept", "application/octet-stream")
                if (token.isNotEmpty() && URL(target).host == "api.github.com") conn.setRequestProperty("Authorization", "Bearer $token")
                val code = conn.responseCode
                if (code in 301..308 && hops < 6) {
                    val next = conn.getHeaderField("Location") ?: throw Exception("The redirect had no address")
                    target = URL(URL(target), next).toString()
                    conn.disconnect()
                    hops++
                    continue
                }
                break
            }
            if (conn.responseCode !in 200..299) throw Exception("GitHub answered ${conn.responseCode}" + if (conn.responseCode == 404) " (private repository? add a token in Settings)" else "")
            val total = conn.contentLengthLong
            val dir = File(cacheDir, "updates").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
            val file = File(dir, "HyPen-update.apk")
            conn.inputStream.use { input ->
                file.outputStream().use { out ->
                    val buf = ByteArray(65536)
                    var done = 0L
                    var last = -1
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        done += n
                        if (total > 0) {
                            val pct = (done * 100 / total).toInt()
                            if (pct != last) { last = pct; js("window.__updateProgress && window.__updateProgress($pct)") }
                        }
                    }
                }
            }
            if (file.length() < 1_000_000) throw Exception("The download looks incomplete")
            installFile(file)
        } catch (e: Exception) {
            js("window.__updateDone && window.__updateDone('error', " + JSONObject.quote(e.message ?: e.javaClass.simpleName) + ")")
        }
    }

    override fun onDestroy() {
        super.onDestroy()
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        web = webView
        webView.addJavascriptInterface(Bridge(), "HyPenNative")
    }

    private fun applyBars(color: Int, darkText: Boolean) {
        window.decorView.setBackgroundColor(color)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }
        val ctl = WindowCompat.getInsetsController(window, window.decorView)
        ctl.isAppearanceLightStatusBars = darkText
        ctl.isAppearanceLightNavigationBars = darkText
    }

    inner class Bridge {
        @JavascriptInterface
        fun saveFile(name: String, mime: String, base64: String): String {
            return try {
                val bytes = Base64.decode(base64, Base64.DEFAULT)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, name)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/HyPen")
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: return "error: Android would not create the file"
                    val out = contentResolver.openOutputStream(uri)
                        ?: return "error: Android would not open the new file"
                    out.use { it.write(bytes) }
                    "ok:Downloads/HyPen"
                } else {
                    val dir = getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: filesDir
                    dir.mkdirs()
                    File(dir, name).writeBytes(bytes)
                    "ok:" + dir.absolutePath
                }
            } catch (e: Exception) {
                "error: " + (e.message ?: e.javaClass.simpleName)
            }
        }

        /** Plain GET on Android's own network stack: no browser limits. Answers window.__nativeGet[id](status, base64). */
        @JavascriptInterface
        fun httpGet(url: String, token: String, id: String) {
            Thread {
                var status = 0
                var b64 = ""
                try {
                    val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    c.connectTimeout = 15000; c.readTimeout = 15000; c.instanceFollowRedirects = true
                    c.setRequestProperty("User-Agent", "HyPen")
                    c.setRequestProperty("Accept", "application/vnd.github+json, application/atom+xml, */*")
                    if (token.isNotEmpty()) c.setRequestProperty("Authorization", "Bearer " + token)
                    status = c.responseCode
                    val stream = if (status in 200..299) c.inputStream else c.errorStream
                    if (stream != null) b64 = Base64.encodeToString(stream.use { it.readBytes() }, Base64.NO_WRAP)
                } catch (e: Exception) { /* status stays 0: the page reports it as offline */ }
                val idq = JSONObject.quote(id)
                runOnUiThread { web?.evaluateJavascript("window.__nativeGet && window.__nativeGet[" + idq + "] && window.__nativeGet[" + idq + "](" + status + ", '" + b64 + "')", null) }
            }.start()
        }

        @JavascriptInterface
        fun installApk(url: String, token: String): String {
            Thread { downloadAndInstall(url, token) }.start()
            return "started"
        }

        @JavascriptInterface
        fun setBars(color: String, darkText: Boolean) {
            runOnUiThread {
                try { applyBars(Color.parseColor(color), darkText) } catch (e: Exception) { /* bad colour: keep the old bars */ }
            }
        }
    }
}
