package com.codexswitch.device

import java.io.ByteArrayOutputStream
import java.io.InputStream

private const val MAX_OUTPUT = 64 * 1024
private const val MAX_COMMAND = 16 * 1024
private const val MAX_CWD = 4096

internal data class ShellCommand(val command: String, val cwd: String?, val timeout: Int) {
    init {
        require(command.isNotBlank() && command.toByteArray().size <= MAX_COMMAND && '\u0000' !in command)
        require(cwd == null || (cwd.startsWith('/') && cwd.toByteArray().size <= MAX_CWD && '\u0000' !in cwd))
        require(timeout in 1..60)
    }

    // Keep the service name fixed. Pass the approved command and working directory as distinct quoted arguments.
    fun input(): ByteArray = buildString {
        if (cwd != null) append("cd ").append(quote(cwd)).append(" || exit 1\n")
        append("exec /system/bin/sh -c ").append(quote(command)).append(" </dev/null\n")
    }.toByteArray()

    private fun quote(value: String) = "'" + value.replace("'", "'\\''") + "'"
}

internal class OutputBuffer {
    private val bytes = ByteArrayOutputStream()
    var truncated = false
        private set

    fun append(chunk: ByteArray, length: Int) {
        val count = minOf(length, MAX_OUTPUT - bytes.size())
        bytes.write(chunk, 0, count)
        if (length > count) truncated = true
    }

    fun drain(stream: InputStream) {
        stream.use {
            val chunk = ByteArray(8192)
            while (true) {
                val read = it.read(chunk)
                if (read < 0) return
                append(chunk, read)
            }
        }
    }

    override fun toString() = bytes.toString("UTF-8")
}

internal class ShellResult {
    private val started = System.nanoTime()
    val stdout = OutputBuffer()
    val stderr = OutputBuffer()
    var exitCode: Int? = null
    fun elapsedMs() = (System.nanoTime() - started) / 1_000_000
}
