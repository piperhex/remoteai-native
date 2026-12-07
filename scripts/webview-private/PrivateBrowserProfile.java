package com.reactnativecommunity.webview;

import android.os.Message;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.reactnativecommunity.webview.events.TopOpenWindowEvent;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/** WebView's default CookieManager belongs to ordinary tabs. Only touch profiles we created. */
final class PrivateBrowserProfile {
    private static final String PREFIX = "remoteai-private-";
    private static String session;
    private static int owners;
    private static boolean swept;
    private boolean attached;
    private final Set<WebView> pending = new HashSet<>();

    static void sweepAfterRestart() {
        if (swept || !WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return;
        swept = true;
        ProfileStore store = ProfileStore.getInstance();
        for (String name : store.getAllProfileNames()) {
            if (name.startsWith(PREFIX)) delete(name);
        }
    }

    private static void delete(String name) {
        try { ProfileStore.getInstance().deleteProfile(name); }
        catch (IllegalStateException busy) { /* A later process sweeps any pending deletions. */ }
    }

    void attach(WebView view) {
        if (attached || !WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return;
        if (session == null) session = PREFIX + UUID.randomUUID();
        try { WebViewCompat.setProfile(view, session); }
        catch (IllegalStateException unavailable) { return; }
        attached = true;
        owners++;
        view.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
        view.getSettings().setSaveFormData(false);
        view.getSettings().setSavePassword(false);
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
    }

    boolean ready() { return attached; }

    boolean openWindow(RNCWebView opener, Message message) {
        if (!attached) return false;
        WebView popup = new WebView(opener.getContext());
        try { WebViewCompat.setProfile(popup, session); }
        catch (IllegalStateException unavailable) { popup.destroy(); return false; }
        pending.add(popup);
        popup.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                WritableMap event = Arguments.createMap();
                event.putString("targetUrl", url);
                opener.dispatchEvent(opener, new TopOpenWindowEvent(RNCWebViewWrapper.getReactTagFromWebView(opener), event));
                view.post(() -> { if (pending.remove(view)) view.destroy(); });
                return true;
            }
        });
        ((WebView.WebViewTransport) message.obj).setWebView(popup);
        message.sendToTarget();
        return true;
    }

    void release() {
        for (WebView popup : pending) popup.destroy();
        pending.clear();
        if (!attached) return;
        attached = false;
        if (--owners == 0) {
            delete(session);
            session = null;
        }
    }
}
