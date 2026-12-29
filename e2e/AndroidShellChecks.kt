package com.codexswitch.device

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit

/** No su binary or Android account is needed for these authorization-boundary tests. */
private class TestProcess(
    stdout: String,
    private val exit: Int = 0,
    private val completed: Boolean = true
) : Process() {
    val received = ByteArrayOutputStream()
    val output = stdout.byteInputStream()
    val errors = "message".byteInputStream()
    var destroyed = false
    override fun getOutputStream() = received
    override fun getInputStream() = output
    override fun getErrorStream() = errors
    override fun exitValue() = exit
    override fun waitFor() = exit
    override fun waitFor(timeout: Long, unit: TimeUnit) = completed
    override fun destroy() { destroyed = true }
}

private fun verifyOptIn() {
    val processes = listOf(TestProcess("0\n"), TestProcess("2000\n"), TestProcess("0\n", exit = 1),
        TestProcess("0\n", completed = false), TestProcess(""), TestProcess("00\n"))
    for (process in processes) {
        var calls = 0
        val shell = RootShell {
            check(it == "/system/bin/id -u")
            calls++
            process
        }
        check(calls == 0)
        check(shell.authorize() == (process === processes.first()))
        check(calls == 1 && process.destroyed && process.received.size() == 0)
    }
    check(!RootShell { throw IOException() }.authorize())
}

private fun verifyRevocation() {
    val check = TestProcess("0\n")
    val denied = TestProcess("2000\n")
    val processes = listOf(check, denied).iterator()
    val root = RootShell { processes.next() }
    check(root.authorize())
    val request = ShellCommand("pwd", "/data/local/tmp", 10)
    val error = runCatching { root.execute(request, ShellResult(), {}) {} }.exceptionOrNull()
    check(error is RootDenied && denied.received.size() == 0 && denied.destroyed)
    val missing = RootShell { throw IOException() }
    check(runCatching { missing.execute(request, ShellResult(), {}) {} }.exceptionOrNull() is RootDenied)
    val cancelled = TestProcess("0\n")
    val shell = RootShell { cancelled }
    check(runCatching { shell.execute(request, ShellResult(), { error("cancelled") }) {} }.isFailure)
    check(cancelled.received.size() == 0 && cancelled.destroyed)
}

private fun verifyOutputAndQuoting() {
    val process = TestProcess("0\nvalue\n", exit = 7)
    val root = RootShell {
        check(it == "/system/bin/id -u; exec /system/bin/sh -s")
        process
    }
    val result = ShellResult()
    val request = ShellCommand("printf 'ok'", "/tmp/a'b", 2)
    root.execute(request, result, {}) { check(it === process && process.received.size() == 0) }
    check(process.received.toString("UTF-8") ==
        "cd '/tmp/a'\\''b' || exit 1\nexec /system/bin/sh -c 'printf '\\''ok'\\''' </dev/null\n")
    check(result.exitCode == 7 && result.stdout.toString() == "value\n")
    check(result.stderr.toString() == "message" && process.destroyed)
    val large = OutputBuffer()
    large.drain("x".repeat(70_000).byteInputStream())
    check(large.truncated && large.toString().length == 65_536)
    check(runCatching { ShellCommand("id", "relative", 1) }.isFailure)
    check(runCatching { ShellCommand("id", null, 0) }.isFailure)
    check(runCatching { ShellCommand("id", null, 61) }.isFailure)
}

private fun frames(vararg data: Pair<Int, String>): DataInputStream {
    val buffer = ByteArrayOutputStream()
    DataOutputStream(buffer).use { out ->
        for ((channel, text) in data) {
            val bytes = text.toByteArray()
            out.write(channel)
            out.writeInt(Integer.reverseBytes(bytes.size))
            out.write(bytes)
        }
    }
    return DataInputStream(buffer.toByteArray().inputStream())
}

private fun verifyAdb() {
    check(frames(1 to "0\n").readAdbIdentity() == AdbIdentity.ROOT)
    check(frames(1 to "2000\n").readAdbIdentity() == AdbIdentity.SHELL)
    frames(1 to "0", 1 to "\n").requireAdbIdentity(AdbIdentity.ROOT)
    val elevated = frames(1 to "0", 1 to "\n")
    check(runCatching { elevated.requireAdbIdentity(AdbIdentity.SHELL) }.exceptionOrNull() is AdbIdentityChanged)
    val reduced = frames(1 to "20", 1 to "00\n")
    check(runCatching { reduced.requireAdbIdentity(AdbIdentity.ROOT) }.exceptionOrNull() is AdbIdentityChanged)
    for (invalid in listOf(frames(1 to "2001\n"), frames(1 to "2000\nX"), frames(2 to "2000\n"),
        frames(1 to "0\nX"), frames(1 to "00\n"), frames(2 to "0\n"), frames(1 to "0"),
        frames(3 to "\u0000"), frames(1 to "200"), frames(1 to ""))) {
        check(runCatching { invalid.readAdbIdentity() }.isFailure)
    }
    val valid = frames(1 to "20", 1 to "00\n", 1 to "ok", 2 to "err", 1 to "\n", 3 to "\u0007")
    valid.requireAdbIdentity(AdbIdentity.SHELL)
    val result = ShellResult()
    valid.readResult(result)
    check(result.stdout.toString() == "ok\n" && result.stderr.toString() == "err" && result.exitCode == 7)
    val large = ShellResult()
    frames(1 to "x".repeat(70_000), 3 to "\u0000").readResult(large)
    check(large.stdout.truncated && large.stdout.toString().length == 65_536 && large.exitCode == 0)
    check(runCatching { frames(3 to "").readResult(ShellResult()) }.isFailure)
    check(inputFrame("x".toByteArray()).contentEquals(byteArrayOf(0,1,0,0,0,120,4,0,0,0,0)))
}

fun main() {
    verifyAdb()
    verifyOptIn()
    verifyRevocation()
    verifyOutputAndQuoting()
    println("Verified ADB shell identity and frames, Root opt-in, revocation, limits and cleanup")
}
