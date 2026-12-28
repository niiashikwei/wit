package com.notes.sync

import org.springframework.data.annotation.Id
import org.springframework.data.mongodb.core.mapping.Document

@Document(collection = "profiles")
data class Profile(@Id val id: String?, val handle: String)
