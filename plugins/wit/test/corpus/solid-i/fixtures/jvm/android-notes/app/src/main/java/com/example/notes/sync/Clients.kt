package com.example.notes.sync

import com.example.notes.data.Note
import com.example.notes.data.SyncClient
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody

class RestSyncClient(private val http: HttpClient, private val base: String) : SyncClient {
    override suspend fun push(notes: List<Note>) {
        http.post("$base/notes") { setBody(notes) }
    }

    override suspend fun pull(since: Long): List<Note> = http.get("$base/notes?since=$since").body()

    override suspend fun resolveConflict(local: Note, remote: Note): Note =
        if (local.updatedAt >= remote.updatedAt) local else remote
}

class WebDavSyncClient(private val http: HttpClient, private val root: String) : SyncClient {
    override suspend fun push(notes: List<Note>) {
        for (n in notes) http.post("$root/${n.id}.md") { setBody(n.body) }
    }

    override suspend fun pull(since: Long): List<Note> {
        TODO("PROPFIND listing")
    }

    override suspend fun resolveConflict(local: Note, remote: Note): Note {
        throw NotImplementedError()
    }
}

class OfflineSyncClient : SyncClient {
    override suspend fun push(notes: List<Note>) {}

    override suspend fun pull(since: Long): List<Note> = emptyList()

    override suspend fun resolveConflict(local: Note, remote: Note): Note? = null
}
