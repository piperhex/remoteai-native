package com.codexswitch.device

import java.io.DataInputStream

private const val PROBE = "shell,v2,raw:/system/bin/id -u"

internal fun checkAdbAccess(adb: WirelessAdb): AdbIdentity =
    checkNotNull(adb.adbConnection).open(PROBE).use { stream ->
        DataInputStream(stream.openInputStream()).readAdbIdentity()
    }

internal fun runAdb(session: DeviceAccess.Debug, command: ShellCommand, result: ShellResult, checkActive: () -> Unit) {
    val connection = checkNotNull(session.adb.adbConnection)
    connection.open("$PROBE && exec /system/bin/sh -s").use { stream ->
        val input = DataInputStream(stream.openInputStream())
        input.requireAdbIdentity(session.identity)
        checkActive()
        val packet = inputFrame(command.input())
        stream.write(packet, 0, packet.size)
        stream.flush()
        input.readResult(result)
    }
}
