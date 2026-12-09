package dev.codexswitch.testing;

import android.app.UiAutomation;
import android.os.Bundle;
import android.util.Base64;
import android.view.accessibility.AccessibilityNodeInfo;
import com.android.uiautomator.core.UiDevice;
import com.android.uiautomator.testrunner.UiAutomatorTestCase;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;

/** Set fixture text through accessibility so a user's IME cannot rewrite scripted queries. */
public final class ComputerComposerInput extends UiAutomatorTestCase {
    private String targetPackage;
    private boolean focusedOnly;

    public void testInput() throws Exception {
        UiAutomation automation = automation();
        AccessibilityNodeInfo root = null;
        for (int attempt = 0; attempt < 20 && root == null; attempt++) {
            root = automation.getRootInActiveWindow();
            if (root == null) Thread.sleep(100);
        }
        assertNotNull("The fixture must be active", root);
        targetPackage = getParams().getString("package", "com.codexswitch.mobile.computermentionstest");
        focusedOnly = getParams().containsKey("focused");
        assertEquals(targetPackage, String.valueOf(root.getPackageName()));
        AccessibilityNodeInfo input = findInput(root);
        assertNotNull("The fixture composer must be visible", input);
        String encoded = getParams().getString("text64");
        String text = encoded == null ? getParams().getString("text")
            : new String(Base64.decode(encoded, Base64.DEFAULT), StandardCharsets.UTF_8);
        assertNotNull("A fixture query is required", text);
        Bundle arguments = new Bundle();
        arguments.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        assertTrue("The composer accepts text", input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments));
        if (getParams().containsKey("selectAll")) {
            input.refresh();
            Bundle selection = new Bundle();
            selection.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0);
            selection.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, text.length());
            assertTrue("The editor selects its text", input.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, selection));
        }
    }

    private AccessibilityNodeInfo findInput(AccessibilityNodeInfo node) {
        if (node == null) return null;
        if (node.isEditable() && node.isVisibleToUser() && (!focusedOnly || node.isFocused())
            && targetPackage.equals(String.valueOf(node.getPackageName()))) {
            return node;
        }
        for (int index = 0; index < node.getChildCount(); index++) {
            AccessibilityNodeInfo input = findInput(node.getChild(index));
            if (input != null) return input;
        }
        return null;
    }

    private UiAutomation automation() throws Exception {
        // The shell runner exposes UiAutomation only through its internal bridge.
        Method getBridge = UiDevice.class.getDeclaredMethod("getAutomatorBridge");
        getBridge.setAccessible(true);
        Object bridge = getBridge.invoke(getUiDevice());
        for (Class<?> type = bridge.getClass(); type != null; type = type.getSuperclass()) {
            for (Field field : type.getDeclaredFields()) {
                if (!UiAutomation.class.isAssignableFrom(field.getType())) continue;
                field.setAccessible(true);
                return (UiAutomation) field.get(bridge);
            }
        }
        throw new IllegalStateException("UiAutomation is unavailable");
    }
}
