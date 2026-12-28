package io.ship.domain.model

import kotlin.test.Test
import kotlin.test.assertFailsWith
import java.util.UUID

class ParcelTest {
    @Test
    fun cannotHandOverTwice() {
        val p = Parcel(ParcelId(UUID.randomUUID()), TrackingNumber("AB123456789CD"), Dimensions(1, 1, 1))
        p.handOver()
        assertFailsWith<IllegalStateException> { p.handOver() }
    }
}
