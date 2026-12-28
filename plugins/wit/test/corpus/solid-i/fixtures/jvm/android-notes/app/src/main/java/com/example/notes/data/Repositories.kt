package com.example.notes.data

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map

class RoomNoteRepository(private val dao: NoteDao) : NoteRepository {
    override fun observeAll(): Flow<List<Note>> = dao.observeAll().map { rows -> rows.map { it.toNote() } }

    override suspend fun get(id: Long): Note? = dao.get(id)?.toNote()

    override suspend fun upsert(note: Note) {
        dao.upsert(NoteEntity.from(note))
    }

    override suspend fun delete(id: Long) {
        dao.delete(id)
    }

    override suspend fun search(query: String): List<Note> = dao.search("%$query%").map { it.toNote() }
}

class InMemoryNoteRepository : NoteRepository {
    private val notes = MutableStateFlow<Map<Long, Note>>(emptyMap())

    override fun observeAll(): Flow<List<Note>> = notes.map { it.values.sortedByDescending(Note::updatedAt) }

    override suspend fun get(id: Long): Note? = notes.value[id]

    override suspend fun upsert(note: Note) {
        notes.value = notes.value + (note.id to note)
    }

    override suspend fun delete(id: Long) {
        notes.value = notes.value - id
    }

    override suspend fun search(query: String): List<Note> = TODO("full-text search for the in-memory store")
}

class AssetNoteRepository(private val assets: Map<String, String>) : NoteRepository {
    private val all = assets.entries.mapIndexed { i, (title, body) -> Note(i.toLong(), title, body, 0) }

    override fun observeAll(): Flow<List<Note>> = MutableStateFlow(all)

    override suspend fun get(id: Long): Note? = all.getOrNull(id.toInt())

    override suspend fun upsert(note: Note) = throw UnsupportedOperationException("bundled notes are read-only")

    override suspend fun delete(id: Long) = throw UnsupportedOperationException("bundled notes are read-only")

    override suspend fun search(query: String): List<Note> = all.filter { query in it.title || query in it.body }
}

abstract class CachingNoteRepository(protected val inner: NoteRepository) : NoteRepository {
    private val cache = HashMap<Long, Note>()

    override suspend fun get(id: Long): Note? = cache[id] ?: inner.get(id)?.also { cache[id] = it }

    override suspend fun upsert(note: Note) {
        cache[note.id] = note
        inner.upsert(note)
    }

    override suspend fun search(query: String): List<Note> = TODO()
}
