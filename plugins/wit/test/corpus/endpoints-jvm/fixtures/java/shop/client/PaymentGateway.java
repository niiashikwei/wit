package com.example.shop.client;

import java.util.Map;

import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

@Service
public class PaymentGateway {

    private final RestTemplate rest;

    public PaymentGateway(RestTemplate rest) {
        this.rest = rest;
    }

    public PaymentDto find(String id) {
        return rest.getForObject("/payments/{id}", PaymentDto.class, id);
    }

    public PaymentDto charge(ChargeRequest request) {
        ResponseEntity<PaymentDto> response = rest.postForEntity("/payments", request, PaymentDto.class);
        return response.getBody();
    }

    public void refund(String id) {
        rest.exchange("/payments/{id}/refund", HttpMethod.DELETE, HttpEntity.EMPTY, Void.class, id);
    }

    public void update(String id, Map<String, Object> changes) {
        rest.put("/payments/{id}", changes, id);
    }

    public void forget(String id) {
        rest.delete("/payments/{id}", id);
    }

    public ResponseEntity<String> health() {
        return rest.getForEntity("https://payments.example.com/actuator/health", String.class);
    }
}
