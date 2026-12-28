package clinic.rooms

@androidx.room.Entity(tableName = "wards")
data class Ward(
    @androidx.room.PrimaryKey val id: Int,
    val name: String,
)
