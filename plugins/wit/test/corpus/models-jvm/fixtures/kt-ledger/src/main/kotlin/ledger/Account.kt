package ledger

import jakarta.persistence.Column
import jakarta.persistence.Embeddable
import jakarta.persistence.Embedded
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.math.BigDecimal

@Entity
@Table(name = "accounts", schema = "ledger")
data class Account(
    @Id val number: String,
    val holder: String,
    @Enumerated(EnumType.STRING) val kind: Kind,
    @Embedded val limits: Limits = Limits(),
) {
    enum class Kind { ASSET, LIABILITY }
}

@Embeddable
data class Limits(
    @Column(name = "daily_limit") val daily: BigDecimal? = null,
    @Column(name = "monthly_limit") val monthly: BigDecimal? = null,
)
