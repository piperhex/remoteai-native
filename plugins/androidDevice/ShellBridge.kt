package com.codexswitch.device

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap

internal fun ReadableMap.shellCommand() = ShellCommand(
    requireNotNull(getString("command")), getString("cwd"), getInt("timeoutSeconds")
)

internal fun ShellResult.response(timedOut: Boolean = false): WritableMap = Arguments.createMap().apply {
    putString("stdout", stdout.toString())
    putString("stderr", stderr.toString())
    val code = exitCode
    if (code == null || timedOut) putNull("exitCode") else putInt("exitCode", code)
    putBoolean("timedOut", timedOut)
    putBoolean("truncated", stdout.truncated || stderr.truncated)
    putDouble("durationMs", elapsedMs().toDouble())
}
