package com.reactnativecommunity.webview;

import android.webkit.WebView;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.UUID;
import org.json.JSONArray;

final class ManagedBrowserStore {
    private static final HashMap<String, ManagedBrowserStore> temporary = new HashMap<>();
    private final String key;
    private final String name;
    private int owners;

    private ManagedBrowserStore(String key, String name) { this.key = key; this.name = name; }

    static ManagedBrowserStore attach(WebView view, String settings) throws Exception {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) throw new IllegalStateException();
        JSONArray data = new JSONArray(settings);
        String key = UUID.nameUUIDFromBytes(data.getString(0).getBytes(StandardCharsets.UTF_8)).toString();
        boolean ephemeral = data.getBoolean(1);
        ManagedBrowserStore store = ephemeral ? temporary.get(key) : null;
        if (store == null) {
            String name = ephemeral ? "remoteai-private-" + UUID.randomUUID() : "remoteai-profile-" + key;
            store = new ManagedBrowserStore(key, name);
        }
        WebViewCompat.setProfile(view, store.name);
        store.owners++;
        if (ephemeral) temporary.put(key, store);
        return store;
    }

    boolean attachPopup(WebView popup) {
        try { WebViewCompat.setProfile(popup, name); return true; }
        catch (IllegalStateException unavailable) { return false; }
    }

    void release() {
        if (--owners != 0 || temporary.get(key) != this) return;
        temporary.remove(key);
        try { ProfileStore.getInstance().deleteProfile(name); }
        catch (IllegalStateException busy) { /* Swept by PrivateBrowserProfile on next startup. */ }
    }
}
