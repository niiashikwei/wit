package giftcard.query

import jakarta.persistence.Entity
import jakarta.persistence.Id

@Entity
data class CardSummary(@Id val id: String = "", val remaining: Int = 0)
