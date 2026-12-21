package app.hypen.writer

import android.content.ContentValues
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.ViewTreeObserver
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
 * 2. Tells the page how tall the on-screen keyboard is (window.__setNativeKb), because Android WebView
 *    does not always resize for it. The page lifts its sheets and composer above it.
 * 3. Back button: asks the page to close the top-most sheet or go back one screen (window.__hypenBack).
 *    Only when the page has nothing to go back to does a second press within 2 seconds exit.
 * 4. window.HyPenNative.saveFile(name, mime, base64) writes into Downloads/HyPen.
 */
class MainActivity : TauriActivity() {

    private var web: WebView? = null
    private var lastBackAt = 0L
    private var lastKb = -1
    private var layoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        applyBars(if (night) Color.BLACK else Color.WHITE, !night)

        val content = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }

        // Keyboard height = how much of the web view the visible window frame cuts off at the bottom.
        val decor = window.decorView
        layoutListener = ViewTreeObserver.OnGlobalLayoutListener {
            val w = web ?: return@OnGlobalLayoutListener
            val frame = Rect()
            decor.getWindowVisibleDisplayFrame(frame)
            val loc = IntArray(2)
            w.getLocationOnScreen(loc)
            val overlapPx = (loc[1] + w.height) - frame.bottom
            val kbPx = if (overlapPx > decor.height * 0.12) overlapPx else 0
            if (kbPx != lastKb) {
                lastKb = kbPx
                val css = Math.round(kbPx / resources.displayMetrics.density)
                w.evaluateJavascript("window.__setNativeKb && window.__setNativeKb($css)", null)
            }
        }
        decor.viewTreeObserver.addOnGlobalLayoutListener(layoutListener)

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

    override fun onDestroy() {
        layoutListener?.let { window.decorView.viewTreeObserver.removeOnGlobalLayoutListener(it) }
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

        @JavascriptInterface
        fun setBars(color: String, darkText: Boolean) {
            runOnUiThread {
                try { applyBars(Color.parseColor(color), darkText) } catch (e: Exception) { /* bad colour: keep the old bars */ }
            }
        }
    }
}
