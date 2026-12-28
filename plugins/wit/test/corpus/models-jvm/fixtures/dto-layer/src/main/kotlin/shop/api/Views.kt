package shop.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

data class UserView(val id: Long, val email: String)

@Serializable
data class UserJson(
    @SerialName("user_id") val id: Long,
    @SerialName("email_address") val email: String,
)

@JvmInline
value class UserId(val raw: Long)
