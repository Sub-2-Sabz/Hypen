package app.hypen.writer

import android.content.ContentValues
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

/**
 * HyPen's Android activity. Replaces the generated one (the build workflow copies it in).
 *
 * 1. Keeps the app between the status bar and the navigation bar, and above the keyboard.
 * 2. Gives the page two functions through `window.HyPenNative`:
 *    saveFile(name, mime, base64) -> "ok:<where>" or "error: <why>"   (writes into Downloads/HyPen)
 *    setBars(color, darkText)     -> tints the system bars to match the app
 */
class MainActivity : TauriActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val content = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
            val b = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        webView.addJavascriptInterface(Bridge(), "HyPenNative")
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

        @JavascriptInterface
        fun setBars(color: String, darkText: Boolean) {
            runOnUiThread {
                try {
                    val c = Color.parseColor(color)
                    window.decorView.setBackgroundColor(c)
                    val ctl = WindowCompat.getInsetsController(window, window.decorView)
                    ctl.isAppearanceLightStatusBars = darkText
                    ctl.isAppearanceLightNavigationBars = darkText
                } catch (e: Exception) {
                    // A bad colour string must never crash the app.
                }
            }
        }
    }
}
