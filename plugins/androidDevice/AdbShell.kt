package com.codexswitch.device

import java.io.DataInputStream

private const val PROBE = "shell,v2,raw:/system/bin/id -u"

/** Never advertise a privileged ADB connection as regular wireless debugging. */
internal fun checkAdbAccess(adb: WirelessAdb) {
    checkNotNull(adb.adbConnection).open(PROBE).use { stream ->
        DataInputStream(stream.openInputStream()).requireShellUid()
    }
}

internal fun runAdb(adb: WirelessAdb, command: ShellCommand, result: ShellResult, checkActive: () -> Unit) {
    val connection = checkNotNull(adb.adbConnection)
    connection.open("$PROBE && exec /system/bin/sh -s").use { stream ->
        val input = DataInputStream(stream.openInputStream())
        input.requireShellUid()
        checkActive()
        val packet = inputFrame(command.input())
        stream.write(packet, 0, packet.size)
        stream.flush()
        input.readResult(result)
    }
}
