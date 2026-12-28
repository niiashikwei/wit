package io.ship.adapters

import retrofit2.http.GET
import retrofit2.http.Query

interface WeatherService {
    @GET("forecast")
    suspend fun forecast(@Query("lat") lat: Double, @Query("lon") lon: Double): Map<String, Any>
}
