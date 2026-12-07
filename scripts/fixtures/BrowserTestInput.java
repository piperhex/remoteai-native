package dev.remoteai.testing;

import android.os.Bundle;
import android.view.accessibility.AccessibilityNodeInfo;
import com.android.uiautomator.core.Configurator;
import com.android.uiautomator.core.UiObject;
import com.android.uiautomator.core.UiSelector;
import com.android.uiautomator.testrunner.UiAutomatorTestCase;

/** Avoid IME composition when entering exact URLs and unsaved drafts in the isolated browser fixture. */
public final class BrowserTestInput extends UiAutomatorTestCase {
    public void testEnter() {
        Configurator.getInstance().setWaitForIdleTimeout(0);
        String packageName = getParams().getString("package", "com.codexswitch.mobile.portmappingtest");
        assertTrue(new Editor(packageName).enter(getParams().getString("text")));
    }

    private static final class Editor extends UiObject {
        Editor(String packageName) {
            super(new UiSelector().packageName(packageName)
                .className("android.widget.EditText").focused(true));
        }

        boolean enter(String text) {
            AccessibilityNodeInfo node = findAccessibilityNodeInfo(5000);
            if (node == null) return false;
            Bundle arguments = new Bundle();
            arguments.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
            try { return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments); }
            finally { node.recycle(); }
        }
    }
}
