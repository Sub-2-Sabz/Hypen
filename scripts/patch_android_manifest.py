#!/usr/bin/env python3
"""Adds what in-app updates need to the Android project that `cargo tauri android init` generates:
the install-packages permission and a FileProvider (its own authority, so it cannot clash with the template's)."""
import pathlib, sys

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "src-tauri/gen/android/app/src/main")
manifest = root / "AndroidManifest.xml"
text = manifest.read_text()

PERM = '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'
PROVIDER = '''<provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${applicationId}.updates"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/hypen_update_paths" />
        </provider>
    '''

if "REQUEST_INSTALL_PACKAGES" not in text:
    assert "<application" in text, "no <application> tag in the manifest"
    text = text.replace("<application", PERM + "\n    <application", 1)
if ".updates" not in text:
    assert "</application>" in text, "no </application> tag in the manifest"
    text = text.replace("</application>", PROVIDER + "</application>", 1)
# The keyboard must shrink the window (or deliver insets) so chat boxes stay visible above it.
import re
if "windowSoftInputMode" not in text:
    text = re.sub(r"(<activity\b)", r'\1 android:windowSoftInputMode="adjustResize"', text, count=1)
manifest.write_text(text)

xml = root / "res" / "xml"
xml.mkdir(parents=True, exist_ok=True)
(xml / "hypen_update_paths.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<paths>\n    <cache-path name="updates" path="updates/" />\n</paths>\n')
assert "REQUEST_INSTALL_PACKAGES" in manifest.read_text() and ".updates" in manifest.read_text() and "adjustResize" in manifest.read_text()
print("patched", manifest)
