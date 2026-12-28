package clinic.api

data class PatientDto(val id: Long, val name: String, val gp: String?)

@JvmInline
value class PatientId(val raw: Long)
