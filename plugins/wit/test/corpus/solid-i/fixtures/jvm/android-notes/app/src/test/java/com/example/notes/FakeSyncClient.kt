package com.example.notes

import com.example.notes.data.Note
import com.example.notes.data.SyncClient

class FakeSyncClient : SyncClient {
    val pushed = mutableListOf<Note>()

    override suspend fun push(notes: List<Note>) {
        pushed += notes
    }

    override suspend fun pull(since: Long): List<Note> = TODO()

    override suspend fun resolveConflict(local: Note, remote: Note): Note = TODO()
}
