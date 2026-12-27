package shop.abumarketplace.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.LayerDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.util.Collections;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The ABU Marketplace app: www.abumarketplace.shop in a native window. Capacitor already sends
 * tel: links to the dialler, asks for location when the shop wants it, and opens the photo picker;
 * this adds the Back button, links that open the app, coloured system bars and the share sheet.
 */
public class MainActivity extends BridgeActivity {

    private static final String SITE = "https://www.abumarketplace.shop";
    private static final String HOST = "www.abumarketplace.shop";
    private static final String BARE_HOST = "abumarketplace.shop";
    private static final int NAVY = Color.rgb(0x00, 0x25, 0x41);

    /** Colours for the strip behind the phone's bottom bar, the same as the shop's own bottom bar. */
    private static final int BOTTOM_LIGHT = Color.WHITE;
    private static final int BOTTOM_DARK = NAVY;

    /** A deeper shade than the header, so the strip behind the clock reads as the phone's, not the app's. */
    private static final int STATUS_STRIP = Color.rgb(0x00, 0x1A, 0x2E);

    /** The thin line between the app and the strip behind the phone's buttons. */
    private static final int LINE_LIGHT = Color.rgb(0xE2, 0xE8, 0xF0);
    private static final int LINE_DARK = Color.rgb(0x1B, 0x33, 0x47);

    private Insets barInsets = Insets.NONE;
    private int keyboardBottom = 0;
    private boolean dark = false;

    /**
     * "Use my location" only needs the country, so the app asks for approximate location and never
     * for the exact spot. The shop is the only page that may ask.
     */
    private GeolocationPermissions.Callback locationAnswer;
    private String locationOrigin;
    private final ActivityResultLauncher<String> askForLocation = registerForActivityResult(
        new ActivityResultContracts.RequestPermission(),
        (granted) -> {
            if (locationAnswer != null) {
                locationAnswer.invoke(locationOrigin, granted, false);
            }
            locationAnswer = null;
            locationOrigin = null;
        }
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) {
            return;
        }

        WebView webView = bridge.getWebView();
        webView.getSettings().setSupportMultipleWindows(true);
        bridge.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppChromeClient());

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                webView,
                "abuApp",
                Collections.singleton(SITE),
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (isMainFrame) {
                        onPageMessage(message.getData());
                    }
                }
            );
        }

        dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        keepPageClearOfSystemBars();
        getOnBackPressedDispatcher().addCallback(this, new BackButton());

        if (savedInstanceState == null) {
            openLink(getIntent());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent);
    }

    @Override
    public void onPause() {
        super.onPause();
        // Android may end the app at any time after this; keep the sign-in and the basket.
        CookieManager.getInstance().flush();
    }

    /** Opens a tapped shop link, such as a product someone shared on WhatsApp, inside the app. */
    private void openLink(Intent intent) {
        if (intent == null || bridge == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri url = intent.getData();
        if (url == null || !"https".equals(url.getScheme())) {
            return;
        }
        String host = url.getHost();
        if (!HOST.equals(host) && !BARE_HOST.equals(host)) {
            return;
        }
        bridge.getWebView().loadUrl(url.buildUpon().authority(HOST).build().toString());
    }

    private void onPageMessage(String data) {
        try {
            JSONObject message = new JSONObject(data);
            switch (message.optString("type")) {
                case "theme" -> {
                    dark = "dark".equals(message.optString("value"));
                    paintSystemBars();
                }
                case "share" -> {
                    Intent send = new Intent(Intent.ACTION_SEND)
                        .setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, message.optString("title"))
                        .putExtra(Intent.EXTRA_TEXT, message.optString("text"));
                    startActivity(Intent.createChooser(send, null));
                }
                default -> {}
            }
        } catch (JSONException ignored) {
            // Not a message this version knows.
        }
    }

    /**
     * Keeps every screen between the phone's status bar (clock, battery) and its Back, Home and
     * Recent apps buttons. The window's frame is padded by the size of those bars, so the page is
     * laid out in the space left between them and nothing of it runs underneath.
     */
    private void keepPageClearOfSystemBars() {
        View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            barInsets = bars;
            keyboardBottom = keyboard.bottom;
            paintSystemBars();
            // Zeroed, not consumed: the page must not add the same space again.
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build();
        });
        ViewCompat.requestApplyInsets(root);
    }

    /**
     * Paints the two bars as strips of their own: a deeper navy behind the clock, and below
     * the page a strip with a thin line on top, so the app visibly ends where the phone's buttons
     * begin.
     */
    private void paintSystemBars() {
        View root = getWindow().getDecorView();
        int bottom = barInsets.bottom;
        int hairline = Math.max(1, Math.round(getResources().getDisplayMetrics().density));
        LayerDrawable strips = new LayerDrawable(
            new Drawable[] {
                new ColorDrawable(dark ? BOTTOM_DARK : BOTTOM_LIGHT),
                new ColorDrawable(STATUS_STRIP),
                new ColorDrawable(bottom == 0 ? Color.TRANSPARENT : dark ? LINE_DARK : LINE_LIGHT),
            }
        );
        strips.setLayerInset(1, 0, 0, 0, bottom);
        strips.setLayerGravity(2, Gravity.BOTTOM | Gravity.FILL_HORIZONTAL);
        strips.setLayerHeight(2, hairline);
        strips.setLayerInsetBottom(2, bottom);
        // A new window background resets the frame's padding to none, so the room for the bars is
        // set again right after it. Without this the page ran under both bars.
        root.setBackground(strips);
        root.setPadding(barInsets.left, barInsets.top, barInsets.right, Math.max(barInsets.bottom, keyboardBottom));
        WindowInsetsControllerCompat icons = WindowCompat.getInsetsController(getWindow(), root);
        icons.setAppearanceLightStatusBars(false);
        icons.setAppearanceLightNavigationBars(!dark);
    }

    /** Opens a page beside the app, always in a real browser, so our own links do not loop back here. */
    private void openInBrowser(Uri url) {
        String browser = CustomTabsClient.getPackageName(this, null);
        if (browser != null && ("https".equals(url.getScheme()) || "http".equals(url.getScheme()))) {
            CustomTabsIntent tab = new CustomTabsIntent.Builder().build();
            tab.intent.setPackage(browser);
            tab.launchUrl(this, url);
        } else if (!bridge.launchIntent(url)) {
            bridge.getWebView().loadUrl(url.toString());
        }
    }

    private static boolean isShop(Uri url) {
        String host = url.getHost();
        return "https".equals(url.getScheme()) && (HOST.equals(host) || BARE_HOST.equals(host));
    }

    private class BackButton extends OnBackPressedCallback {

        BackButton() {
            super(true);
        }

        @Override
        public void handleOnBackPressed() {
            WebView webView = bridge.getWebView();
            webView.evaluateJavascript("window.abuBack ? window.abuBack() : false", (handled) -> {
                if ("true".equals(handled)) {
                    return;
                }
                // Nothing open to close: go back a page, then step out to the home screen and keep
                // the shop where it was.
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            });
        }
    }

    private class AppWebViewClient extends BridgeWebViewClient {

        AppWebViewClient() {
            super(bridge);
        }

        /** The bare address only forwards to www; follow it here instead of leaving the app. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (request.isForMainFrame() && "https".equals(url.getScheme()) && BARE_HOST.equals(url.getHost())) {
                view.loadUrl(url.buildUpon().authority(HOST).build().toString());
                return true;
            }
            return super.shouldOverrideUrlLoading(view, request);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            // The shop has its own "not found" pages; only a site that is down gets the app's offline page.
            if (response.getStatusCode() >= 500) {
                super.onReceivedHttpError(view, request, response);
            }
        }
    }

    private class AppChromeClient extends BridgeWebChromeClient {

        AppChromeClient() {
            super(bridge);
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!isShop(Uri.parse(origin))) {
                callback.invoke(origin, false, false);
                return;
            }
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                callback.invoke(origin, true, false);
                return;
            }
            if (locationAnswer != null) {
                locationAnswer.invoke(locationOrigin, false, false);
            }
            locationAnswer = callback;
            locationOrigin = origin;
            askForLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION);
        }

        /** Links marked "new window": WhatsApp, Facebook, maps, and shop pages such as the Terms. */
        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message result) {
            if (!isUserGesture) {
                return false;
            }
            WebView popup = new WebView(MainActivity.this);
            popup.setWebViewClient(
                new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView window, WebResourceRequest request) {
                        Uri url = request.getUrl();
                        if (isShop(url)) {
                            openInBrowser(url);
                        } else {
                            bridge.launchIntent(url);
                        }
                        window.post(window::destroy);
                        return true;
                    }
                }
            );
            ((WebView.WebViewTransport) result.obj).setWebView(popup);
            result.sendToTarget();
            return true;
        }
    }
}
