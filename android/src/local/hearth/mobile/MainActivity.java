package local.hearth.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Locale;

/** A window on the phone page of a Glaring server (mobile.js). Only the address is native. */
public class MainActivity extends Activity {
    private static final int BACKGROUND = Color.rgb(0x11, 0x12, 0x14);
    private FrameLayout root;
    private WebView web;
    private String origin = "";
    /** An address nobody answers at would otherwise stay blank for minutes. */
    private static final int TIMEOUT_MS = 15000;
    private static final String HINT = "\nLäuft Glaring und ist dort der Handy-Zugriff an? Am PC zu Hause: bist du im selben WLAN?";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable giveUp;
    private View waiting;
    /** The page's file input that waits for the chosen images. */
    private ValueCallback<Uri[]> chooser;
    private static final int CHOOSE_IMAGES = 1;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        // Android 15 draws behind the system bars and the keyboard: keep clear of them.
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        String saved = prefs().getString("address", "");
        if (saved.isEmpty()) showSetup(""); else open(saved);
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("hearth", MODE_PRIVATE);
    }

    /**
     * "192.168.1.5" -> "http://192.168.1.5:4456" (the computer at home),
     * "glaring.example.ch" -> "https://glaring.example.ch" (a remote server). A path is dropped.
     */
    static String toOrigin(String typed) {
        String a = typed.trim();
        String scheme = "";
        int at = a.indexOf("://");
        if (at >= 0) {
            scheme = a.substring(0, at).toLowerCase(Locale.ROOT);
            a = a.substring(at + 3);
        }
        a = a.split("/", 2)[0].toLowerCase(Locale.ROOT);
        if (a.isEmpty()) return "";
        if (!scheme.isEmpty()) return scheme + "://" + a;
        String host = a.split(":", 2)[0];
        boolean local = host.matches("[0-9.]+") || host.endsWith(".local") || !host.contains(".");
        if (!local) return "https://" + a;
        return "http://" + (a.contains(":") ? a : a + ":4456");
    }

    private void showSetup(String problem) {
        closeWeb();
        LinearLayout box = column();

        TextView text = new TextView(this);
        text.setText("Adresse von Glaring (Einstellungen → Handy-Zugriff), z. B. 192.168.1.5:4456 oder glaring.example.ch");
        text.setTextColor(Color.LTGRAY);
        text.setTextSize(16);
        box.addView(text);

        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setImeOptions(EditorInfo.IME_ACTION_GO);
        input.setTextColor(Color.WHITE);
        input.setText(prefs().getString("address", "").replace("http://", ""));
        box.addView(input);

        Button go = new Button(this);
        go.setText("Verbinden");
        go.setOnClickListener(v -> {
            String a = toOrigin(input.getText().toString());
            if (!a.isEmpty()) open(a);
        });
        input.setOnEditorActionListener((v, action, event) -> go.performClick());
        box.addView(go);

        if (!problem.isEmpty()) {
            TextView error = new TextView(this);
            error.setText(problem);
            error.setTextColor(Color.rgb(0xff, 0x7b, 0x72));
            box.addView(error);
        }
        root.removeAllViews();
        root.addView(box);
    }

    private LinearLayout column() {
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(BACKGROUND);
        return box;
    }

    /** Lies over the page until it has loaded. */
    private View connecting(String address) {
        LinearLayout box = column();
        TextView text = new TextView(this);
        text.setText("Verbinde mit " + address.replace("http://", "") + " …");
        text.setTextColor(Color.LTGRAY);
        text.setTextSize(16);
        box.addView(text);
        Button change = new Button(this);
        change.setText("Adresse ändern");
        change.setOnClickListener(v -> showSetup(""));
        box.addView(change);
        return box;
    }

    /** The page is there, or given up: nothing is waited for any more. */
    private void stopWaiting() {
        handler.removeCallbacks(giveUp);
        if (waiting != null) root.removeView(waiting);
        waiting = null;
    }

    private void open(String address) {
        closeWeb();
        origin = address;
        prefs().edit().putString("address", address).apply();
        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // the token of the pairing
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // GlaringFiles: tells the page that file inputs work here.
        s.setUserAgentString(s.getUserAgentString() + " GlaringApp GlaringFiles");
        // Without this a file input does nothing.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                chosen(null);
                chooser = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(pick, CHOOSE_IMAGES);
                } catch (ActivityNotFoundException e) {
                    chosen(null);
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.equals("hearth:setup")) showSetup("");
                // A remote server without phone access sends on to its passkey login, which cannot
                // work in here.
                if (url.startsWith(origin + "/login")) {
                    showSetup("Dieser Server hat noch keinen Handy-Zugriff. Er braucht Glaring 1.11.0 oder neuer (auf dem Server: glaring update).");
                }
                // Nothing but the phone page is shown here.
                return !url.startsWith(origin + "/m/");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                // Also reported for a page that failed: that one is closed by then.
                if (view == web) stopWaiting();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (view == web && request.isForMainFrame()) {
                    showSetup("Der Server antwortet mit " + response.getStatusCode() + "." + HINT);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showSetup("Keine Verbindung: " + error.getDescription() + HINT);
                }
            }
        });
        root.removeAllViews();
        root.addView(web);
        waiting = connecting(address);
        root.addView(waiting);
        giveUp = () -> showSetup("Keine Antwort von " + address.replace("http://", "") + "." + HINT);
        handler.postDelayed(giveUp, TIMEOUT_MS);
        web.loadUrl(address + "/m/");
    }

    /** Every file input must get an answer, or it stays dead. */
    private void chosen(Uri[] files) {
        if (chooser != null) chooser.onReceiveValue(files);
        chooser = null;
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != CHOOSE_IMAGES) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                files = new Uri[many.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = many.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                files = new Uri[] { data.getData() };
            }
        }
        chosen(files);
    }

    private void closeWeb() {
        chosen(null);
        stopWaiting();
        if (web == null) return;
        root.removeView(web);
        web.destroy();
        web = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }
}
