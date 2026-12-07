package app.bill.ledger;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/index.html";
    private static final int OPEN_BACKUP = 1;
    private static final int SAVE_EXPORT = 2;
    private static final int PAPER = 0xfff3f1eb;
    private static final String APPEARANCE = "bill-appearance";
    private static final String BACK_ACTION = "(() => {"
            + "if(document.documentElement.hasAttribute('data-opening')) return true;"
            + "const picker=document.getElementById('option-picker'); if(picker?.open){picker.close();return true;}"
            + "const task=document.getElementById('dialog'); if(task?.open){task.close();return true;}"
            + "const entry=document.getElementById('entry-sheet');"
            + "if(entry?.open){document.getElementById('cancel-edit').click();return true;}"
            + "return false;})()";

    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> fileChooser;
    private Export pendingExport;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        setContentView(root);
        int paper = getSharedPreferences(APPEARANCE, MODE_PRIVATE).getInt("paper", PAPER);
        configureWindow(paper);

        web = new WebView(this);
        web.setBackgroundColor(paper);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Files(), "BillFiles");
        web.setWebViewClient(new Assets());
        web.setWebChromeClient(new FilePicker());
        web.loadUrl(START + (ValueAnimator.areAnimatorsEnabled() ? "" : "?motion=off"));
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    private void configureWindow(int paper) {
        if (Build.VERSION.SDK_INT >= 30) {
            Window window = getWindow();
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        applyPaper(paper);
    }

    private void applyPaper(int color) {
        root.setBackgroundColor(color);
        Window window = getWindow();
        boolean light = Color.luminance(color) > 0.35f;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (controller != null) controller.setSystemBarsAppearance(light ? flags : 0, flags);
        } else {
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            window.getDecorView().setSystemUiVisibility(light
                    ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        }
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getEncodedAuthority());
    }

    private final class Assets extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getEncodedPath();
            if (isLocal(uri) && "/assets/index.html".equals(path) && request.isForMainFrame()) {
                try {
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK",
                            Collections.singletonMap("Cache-Control", "no-store"), getAssets().open("index.html"));
                } catch (IOException ignored) {
                    return emptyResponse(404, "Not Found");
                }
            }
            return emptyResponse(403, "Forbidden");
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            return !isLocal(uri) || !"/assets/index.html".equals(uri.getEncodedPath());
        }
    }

    private static WebResourceResponse emptyResponse(int status, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", status, reason,
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private final class FilePicker extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileChooser != null) fileChooser.onReceiveValue(null);
            fileChooser = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES,
                    new String[]{"application/json", "text/plain", "application/octet-stream"});
            try {
                startActivityForResult(intent, OPEN_BACKUP);
            } catch (ActivityNotFoundException ignored) {
                fileChooser = null;
                callback.onReceiveValue(null);
                view.evaluateJavascript("dispatchEvent(new Event('bill-backup-picker-unavailable'))", null);
            }
            return true;
        }
    }

    private final class Files {
        @JavascriptInterface
        public void setPaperColor(String value) {
            if (value == null || !value.matches("#[0-9a-fA-F]{6}")) return;
            int color = Color.parseColor(value);
            runOnUiThread(() -> {
                applyPaper(color);
                web.setBackgroundColor(color);
                getSharedPreferences(APPEARANCE, MODE_PRIVATE).edit().putInt("paper", color).apply();
            });
        }

        @JavascriptInterface
        public void save(int id, String filename, String mime, String base64) {
            runOnUiThread(() -> startExport(id, filename, mime, base64));
        }
    }

    private void startExport(int id, String filename, String mime, String base64) {
        if (pendingExport != null) {
            reportExport(id, "busy");
            return;
        }
        boolean json = "application/json".equals(mime);
        if ((!json && !"image/png".equals(mime)) || filename == null || base64 == null
                || filename.length() > 128 || filename.contains("/") || filename.contains("\\")
                || !filename.endsWith(json ? ".json" : ".png") || base64.length() > 24_000_000) {
            reportExport(id, "failed");
            return;
        }
        pendingExport = new Export(id, base64);
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(intent, SAVE_EXPORT);
        } catch (ActivityNotFoundException ignored) {
            finishExport(pendingExport, "failed");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        boolean content = uri != null && "content".equals(uri.getScheme());
        if (requestCode == OPEN_BACKUP && fileChooser != null) {
            ValueCallback<Uri[]> callback = fileChooser;
            fileChooser = null;
            callback.onReceiveValue(content ? new Uri[]{uri} : null);
        } else if (requestCode == SAVE_EXPORT && pendingExport != null) {
            Export result = pendingExport;
            if (!content) finishExport(result, "cancelled");
            else new Thread(() -> writeExport(result, uri), "bill-export").start();
        }
    }

    private void writeExport(Export result, Uri uri) {
        String status = "failed";
        try (OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
            if (output == null) throw new IOException("Missing output stream");
            output.write(Base64.decode(result.base64, Base64.NO_WRAP));
            output.flush();
            status = "saved";
        } catch (IOException | IllegalArgumentException | SecurityException ignored) {
            status = "failed";
        }
        String outcome = status;
        runOnUiThread(() -> finishExport(result, outcome));
    }

    private void finishExport(Export result, String status) {
        if (pendingExport == result) pendingExport = null;
        reportExport(result.id, status);
    }

    private void reportExport(int id, String status) {
        if (!isDestroyed()) {
            web.evaluateJavascript("dispatchEvent(new CustomEvent('bill-file-result',{detail:{id:"
                    + id + ",status:'" + status + "'}}))", null);
        }
    }

    private static final class Export {
        final int id;
        final String base64;

        Export(int id, String base64) {
            this.id = id;
            this.base64 = base64;
        }
    }

    private void handleBack() {
        web.evaluateJavascript(BACK_ACTION, handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onDestroy() {
        if (fileChooser != null) fileChooser.onReceiveValue(null);
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
