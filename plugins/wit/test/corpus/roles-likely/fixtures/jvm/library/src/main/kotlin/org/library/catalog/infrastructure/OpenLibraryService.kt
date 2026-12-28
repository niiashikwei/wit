package org.library.catalog.infrastructure

import okhttp3.OkHttpClient
import okhttp3.Request

class OpenLibraryService(private val http: OkHttpClient = OkHttpClient()) {
    fun titleFor(isbn: String): String? {
        val req = Request.Builder().url("https://openlibrary.org/isbn/$isbn.json").build()
        http.newCall(req).execute().use { res -> return if (res.isSuccessful) res.body?.string() else null }
    }
}
