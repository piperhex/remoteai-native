package com.codexswitch.downloads

/** Volatile intent: app restarts and explicit pauses never restart transfers automatically. */
internal class DownloadRetries {
  private var maxRetries = 100
  private var intervalMs = 1000L
  private val attempts = mutableMapOf<String, Int>()
  private val waiting = mutableMapOf<String, Long>()

  fun configure(limit: Int, seconds: Int) {
    require(limit >= 0 && seconds in 1..Int.MAX_VALUE / 1000)
    maxRetries = limit
    intervalMs = seconds * 1000L
  }

  fun defer(task: DownloadTask, now: Long): Boolean {
    val count = attempts[task.id] ?: 0
    if (count >= maxRetries) return false
    attempts[task.id] = count + 1
    waiting[task.id] = now + intervalMs
    return true
  }

  fun waiting(id: String) = waiting.containsKey(id)
  fun nextDelay(now: Long): Long? = waiting.values.minOrNull()?.let { (it - now).coerceAtLeast(0L) }
  fun releaseReady(now: Long): Boolean = waiting.entries.removeAll { it.value <= now }
  fun clear(id: String) { attempts.remove(id); waiting.remove(id) }
}
