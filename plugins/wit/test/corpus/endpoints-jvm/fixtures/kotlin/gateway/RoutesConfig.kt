package com.example.gateway

import org.springframework.cloud.gateway.route.RouteLocator
import org.springframework.cloud.gateway.route.builder.RouteLocatorBuilder
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.servlet.config.annotation.CorsRegistry
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer

@Configuration
@RequestMapping("/config")
class RoutesConfig : WebMvcConfigurer {

    @Bean
    fun routes(builder: RouteLocatorBuilder): RouteLocator = builder.routes()
        .route("users") { it.path("/users/**").uri("lb://users") }
        .route("orders") { r -> r.path("/orders/**").filters { f -> f.stripPrefix(1) }.uri("lb://orders") }
        .build()

    override fun addCorsMappings(registry: CorsRegistry) {
        registry.addMapping("/api/**").allowedMethods("GET", "POST")
    }

    @GetMapping("/routes")
    fun listRoutes(): List<String> = listOf("/users/**", "/orders/**")
}
