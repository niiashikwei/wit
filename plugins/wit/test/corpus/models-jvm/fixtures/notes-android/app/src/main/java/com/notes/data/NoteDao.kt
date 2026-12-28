package com.notes.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query

@Dao
interface NoteDao {
    @Query("SELECT * FROM notes ORDER BY id DESC")
    fun all(): List<NoteEntity>

    @Insert
    fun add(note: NoteEntity)
}
