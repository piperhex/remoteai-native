package com.codexswitch.device

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

internal class RootDenied : Exception()

/** The permission manager sees a fixed identity check. No remote text is passed to su. */
internal class RootShell(private val launch: (String) -> Process = { ProcessBuilder("su", "-c", it).start() }) {
    private val probe = "/system/bin/id -u"

    /** Called only by the local opt-in control. */
    fun authorize(): Boolean {
        val process = try { launch(probe) } catch (_: IOException) { return false }
        try {
            process.outputStream.close()
            return process.waitFor(25, TimeUnit.SECONDS) && process.exitValue() == 0 &&
                process.inputStream.bufferedReader().use { it.readLine() } == "0"
        } finally {
            process.destroyForcibly()
        }
    }

    /** A fresh shell for each approval. Withhold the command until this process also reports uid 0. */
    fun execute(command: ShellCommand, result: ShellResult, checkActive: () -> Unit, started: (Process) -> Unit) {
        val process = try {
            launch("$probe; exec /system/bin/sh -s")
        } catch (_: IOException) {
            throw RootDenied()
        }
        try {
            started(process)
            val output = process.inputStream.buffered()
            if (output.read() != '0'.code || output.read() != '\n'.code) throw RootDenied()
            val errorReader = thread(name = "device-stderr") {
                try {
                    result.stderr.drain(process.errorStream)
                } catch (_: IOException) {
                    // Cancellation closes both output pipes.
                }
            }
            checkActive()
            process.outputStream.use { it.write(command.input()) }
            result.stdout.drain(output)
            result.exitCode = process.waitFor()
            errorReader.join()
        } finally {
            process.destroyForcibly()
            process.outputStream.close()
            process.inputStream.close()
            process.errorStream.close()
        }
    }
}
