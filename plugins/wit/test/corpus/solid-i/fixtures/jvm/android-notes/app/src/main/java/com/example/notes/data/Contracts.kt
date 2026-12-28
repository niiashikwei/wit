package com.example.notes.data

import kotlinx.coroutines.flow.Flow

data class Note(val id: Long, val title: String, val body: String, val updatedAt: Long)

interface NoteRepository {
    fun observeAll(): Flow<List<Note>>
    suspend fun get(id: Long): Note?
    suspend fun upsert(note: Note)
    suspend fun delete(id: Long)
    suspend fun search(query: String): List<Note>
}

interface SyncClient {
    suspend fun push(notes: List<Note>)
    suspend fun pull(since: Long): List<Note>
    suspend fun resolveConflict(local: Note, remote: Note): Note?
}

interface Analytics {
    fun screen(name: String)
    fun event(name: String, props: Map<String, Any> = emptyMap())
    fun identify(userId: String)
    fun flush()
}

interface Preferences {
    var darkMode: Boolean
    fun getString(key: String): String?
    fun putString(key: String, value: String)
    fun clear()
}

interface Exporter {
    fun exportMarkdown(note: Note): String
    fun exportPdf(note: Note): ByteArray
    fun exportHtml(note: Note): String = "<pre>${exportMarkdown(note)}</pre>"
}
