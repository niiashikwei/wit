package com.example.it;

import static io.restassured.RestAssured.given;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.reactive.server.WebTestClient;
import org.springframework.web.client.RestClient;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApiIT {

    @Autowired
    private WebTestClient client;

    private final RestClient rest = RestClient.create("http://localhost:8080");

    @Test
    void listsProducts() {
        client.get().uri("/api/v1/products").exchange().expectStatus().isOk();
    }

    @Test
    void createsAnOrder() {
        client.post().uri("/api/orders").bodyValue("{}").exchange().expectStatus().isOk();
    }

    @Test
    void deletesAProduct() {
        client.delete().uri("/api/v1/products/{id}", 1).exchange().expectStatus().isNoContent();
    }

    @Test
    void restAssured() {
        given().when().get("/api/admin/health").then().statusCode(200);
        given().body("{}").when().put("/api/admin/settings").then().statusCode(200);
    }

    @Test
    void restClient() {
        rest.get().uri("/api/comments/{id}", 7).retrieve().body(String.class);
    }
}
