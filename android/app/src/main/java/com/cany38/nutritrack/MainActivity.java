package com.cany38.nutritrack;

import android.Manifest;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String PREFS = "nutritrack_ui";
    private static final String KEY_ASKED_NOTIFICATIONS = "asked_post_notifications";

    private ActivityResultLauncher<String> notificationPermission;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NutriTrackPlugin.class);
        notificationPermission = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(), granted -> {
                    // Sharing works either way; without the permission the
                    // foreground notice simply stays hidden on Android 13 and later.
                });
        super.onCreate(savedInstanceState);
        handleBackInsideTheApp();
        askNotificationPermissionOnce();
    }

    /**
     * Capacitor leaves the system Back action to the activity, which would close
     * the app from any screen. The web app records each screen and open sheet in
     * the WebView history, so Back steps through that first and only leaves the
     * app once it is back on the first screen.
     */
    private void handleBackInsideTheApp() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() == null ? null : getBridge().getWebView();
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }

    /**
     * Asks once for the notification permission (Android 13 and later). The
     * sharing service runs either way; only its foreground notice needs it.
     */
    private void askNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ASKED_NOTIFICATIONS, false)) return;
        prefs.edit().putBoolean(KEY_ASKED_NOTIFICATIONS, true).apply();
        try {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS);
        } catch (Exception ignored) {
            // The registry is not ready; sharing is unaffected.
        }
    }
}