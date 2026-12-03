package pk.edu.ghs.darbardhundayshah.results;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(true);
            settings.setSupportMultipleWindows(true);
            String ua = settings.getUserAgentString();
            if (ua != null && ua.contains("; wv")) {
                settings.setUserAgentString(ua.replace("; wv", ""));
            }
            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);
            webView.addJavascriptInterface(new AndroidSchoolBridge(webView), "AndroidSchoolBridge");
        }
    }

    private class AndroidSchoolBridge {
        private final WebView webView;

        AndroidSchoolBridge(WebView webView) {
            this.webView = webView;
        }

        @JavascriptInterface
        public void printCurrentPage(final String jobName) {
            runOnUiThread(() -> {
                try {
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager == null) {
                        Toast.makeText(
                            MainActivity.this,
                            "Android Print Service is unavailable on this device.",
                            Toast.LENGTH_SHORT
                        ).show();
                        return;
                    }
                    String safeJobName = (jobName == null || jobName.trim().isEmpty())
                        ? "GHS Result Manager Document"
                        : jobName.trim();
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(safeJobName);
                    PrintAttributes attributes = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build();
                    printManager.print(safeJobName, adapter, attributes);
                } catch (Exception e) {
                    Toast.makeText(
                        MainActivity.this,
                        "Unable to open Android Print dialog: " + e.getMessage(),
                        Toast.LENGTH_LONG
                    ).show();
                }
            });
        }

        @JavascriptInterface
        public void saveBase64File(final String base64Data, final String fileName, final String mimeType) {
            new Thread(() -> {
                String safeName = sanitizeFileName(fileName);
                String resolvedMime = (mimeType == null || mimeType.trim().isEmpty())
                    ? "application/octet-stream"
                    : mimeType.trim();

                try {
                    byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                        values.put(MediaStore.Downloads.MIME_TYPE, resolvedMime);
                        values.put(
                            MediaStore.Downloads.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/GHS Result Manager"
                        );
                        values.put(MediaStore.Downloads.IS_PENDING, 1);

                        ContentResolver resolver = getContentResolver();
                        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (uri == null) {
                            throw new IllegalStateException("Could not create file in Downloads.");
                        }

                        try (OutputStream out = resolver.openOutputStream(uri)) {
                            if (out == null) {
                                throw new IllegalStateException("Could not open Downloads output stream.");
                            }
                            out.write(bytes);
                            out.flush();
                        }

                        values.clear();
                        values.put(MediaStore.Downloads.IS_PENDING, 0);
                        resolver.update(uri, values, null, null);
                    } else {
                        File downloadsDir = Environment.getExternalStoragePublicDirectory(
                            Environment.DIRECTORY_DOWNLOADS
                        );
                        File appDir = new File(downloadsDir, "GHS Result Manager");
                        if (!appDir.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            appDir.mkdirs();
                        }
                        File outFile = new File(appDir, safeName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(bytes);
                            fos.flush();
                        }
                    }

                    runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "Saved to Downloads/GHS Result Manager/" + safeName,
                        Toast.LENGTH_LONG
                    ).show());
                } catch (Exception e) {
                    runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "Failed to save file: " + e.getMessage(),
                        Toast.LENGTH_LONG
                    ).show());
                }
            }).start();
        }

        private String sanitizeFileName(String raw) {
            if (raw == null || raw.trim().isEmpty()) {
                return "GHS_Export_" + System.currentTimeMillis() + ".pdf";
            }
            String cleaned = raw.trim().replaceAll("[\\\\/:*?\"<>|]+", "_");
            return cleaned.length() > 110 ? cleaned.substring(0, 110) : cleaned;
        }
    }
}
