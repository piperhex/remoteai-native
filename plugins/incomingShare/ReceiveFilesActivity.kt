package com.codexswitch.incoming

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors

/** Owns temporary read grants until every stream has been copied, including on a cold launch. */
class ReceiveFilesActivity : Activity() {
    companion object {
        private val worker = Executors.newSingleThreadExecutor()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) { finish(); return }
        worker.execute {
            val root = File(cacheDir, "incoming-share")
            val id = UUID.randomUUID().toString()
            val staging = File(root, ".$id")
            try {
                check(staging.mkdirs())
                val files = JSONArray()
                val uris = incomingUris()
                require(uris.isNotEmpty())
                for ((index, uri) in uris.withIndex()) files.put(copyItem(uri, staging, index))
                File(staging, "files.json").writeText(files.toString())
                check(staging.renameTo(File(root, id)))
            } catch (failure: Exception) {
                staging.deleteRecursively()
                // An empty batch lets the host present its localized read error.
                if (staging.mkdirs()) {
                    File(staging, "files.json").writeText("[]")
                    staging.renameTo(File(root, id))
                }
            } finally {
                runOnUiThread {
                    val launch = packageManager.getLaunchIntentForPackage(packageName)
                    launch?.apply {
                        action = Intent.ACTION_VIEW
                        data = Uri.parse("remoteai-inbox://received/$id")
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP
                    }?.let { startActivity(it) }
                    finish()
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun incomingUris(): List<Uri> {
        val streams = when (intent.action) {
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> return emptyList()
        }
        val clip = intent.clipData
        return (streams + (0 until (clip?.itemCount ?: 0)).mapNotNull { clip?.getItemAt(it)?.uri }).distinct()
    }

    private fun copyItem(uri: Uri, directory: File, index: Int): JSONObject {
        require(uri.scheme == "content")
        val authority = requireNotNull(uri.authority).substringAfterLast('@')
        val provider = packageManager.resolveContentProvider(authority, 0)
        require(provider?.applicationInfo?.uid != applicationInfo.uid && !authority.startsWith("$packageName."))
        val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null
        }?.substringAfterLast('/')?.substringAfterLast('\\')?.takeIf { it.isNotBlank() } ?: "file-${index + 1}"
        val extension = name.substringAfterLast('.', "").lowercase()
        val mime = contentResolver.getType(uri)?.takeUnless { it == "application/octet-stream" }
            ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
        val file = File(directory, index.toString())
        val input = contentResolver.openInputStream(uri) ?: throw IOException()
        input.use { source -> file.outputStream().use { target -> source.copyTo(target) } }
        return JSONObject().put("name", name).put("mime", mime).put("size", file.length())
    }
}
