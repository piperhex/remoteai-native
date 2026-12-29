package com.codexswitch.device

import java.io.DataInputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

private const val STDIN = 0
private const val STDOUT = 1
private const val STDERR = 2
private const val EXIT = 3
private const val CLOSE_STDIN = 4
private const val HEADER_SIZE = 5
private const val MAX_FRAME = 1024 * 1024

internal enum class AdbIdentity(val mode: String) { SHELL("adb"), ROOT("root") }
internal class AdbIdentityChanged : Exception()

/** Accept only a complete id response, including when it spans several stdout frames. */
internal fun DataInputStream.readAdbIdentity(): AdbIdentity {
    val expected = "2000\n".toByteArray()
    val uid = ByteArray(expected.size)
    var length = 0
    while (length < expected.size) {
        if (readUnsignedByte() != STDOUT) throw IOException()
        val size = frameSize()
        if (size !in 1..(uid.size - length)) throw IOException()
        readFully(uid, length, size)
        length += size
        if (length == 2 && uid[0] == '0'.code.toByte() && uid[1] == '\n'.code.toByte()) return AdbIdentity.ROOT
        if (uid[length - 1] == '\n'.code.toByte()) break
    }
    if (!uid.contentEquals(expected)) throw IOException()
    return AdbIdentity.SHELL
}

/** Never send user input to a shell with different privileges from the approved connection. */
internal fun DataInputStream.requireAdbIdentity(expected: AdbIdentity) {
    if (readAdbIdentity() != expected) throw AdbIdentityChanged()
}

internal fun inputFrame(bytes: ByteArray): ByteArray =
    ByteBuffer.allocate(bytes.size + 2 * HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        .put(STDIN.toByte()).putInt(bytes.size).put(bytes)
        .put(CLOSE_STDIN.toByte()).putInt(0).array()

private fun DataInputStream.frameSize(): Int {
    val size = Integer.reverseBytes(readInt())
    if (size !in 0..MAX_FRAME) throw IOException()
    return size
}

/** ADB shell v2 carries independent stdout, stderr and exit status across packet boundaries. */
internal fun DataInputStream.readResult(result: ShellResult) {
    val chunk = ByteArray(8192)
    while (true) {
        val channel = readUnsignedByte()
        var remaining = frameSize()
        val output = when (channel) {
            STDOUT -> result.stdout
            STDERR -> result.stderr
            EXIT -> {
                if (remaining != 1) throw IOException()
                result.exitCode = readUnsignedByte()
                return
            }
            else -> throw IOException()
        }
        while (remaining > 0) {
            val size = minOf(remaining, chunk.size)
            readFully(chunk, 0, size)
            output.append(chunk, size)
            remaining -= size
        }
    }
}
