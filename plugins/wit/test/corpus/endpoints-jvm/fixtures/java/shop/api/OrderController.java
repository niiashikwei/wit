package com.example.shop.api;

import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.reactive.function.client.WebClient;

@RestController
@RequestMapping(path = "/api/orders", produces = "application/json")
public class OrderController {

    private static final Logger log = LoggerFactory.getLogger(OrderController.class);

    private final OrderService orders;
    private final RestTemplate restTemplate;
    private final WebClient webClient;

    public OrderController(OrderService orders, RestTemplate restTemplate, WebClient webClient) {
        this.orders = orders;
        this.restTemplate = restTemplate;
        this.webClient = webClient;
    }

    @GetMapping("")
    public List<OrderDto> list() {
        return orders.all();
    }

    @GetMapping("/{orderId:\\d+}")
    public OrderDto get(@PathVariable long orderId) {
        return orders.get(orderId);
    }

    @PostMapping({"", "/"})
    public OrderDto place(@RequestBody NewOrder order) {
        Integer stock = webClient.get().uri("/api/inventory/{sku}", order.sku()).retrieve().bodyToMono(Integer.class).block();
        if (stock == null || stock < order.quantity()) {
            throw new OutOfStockException(order.sku());
        }
        ResponseEntity<PaymentDto> paid = restTemplate.postForEntity("/api/payments", order.payment(), PaymentDto.class);
        log.info("POST /api/orders/export queued for {}", paid.getBody());
        return orders.place(order, paid.getBody());
    }

    @RequestMapping(value = "/{orderId}/cancel", method = {RequestMethod.POST, RequestMethod.PUT})
    public OrderDto cancel(@PathVariable long orderId) {
        return orders.cancel(orderId);
    }

    @DeleteMapping(value = "/{orderId}")
    public void delete(@PathVariable long orderId) {
        orders.delete(orderId);
    }

    @GetMapping(path = {"/{orderId}/items", "/{orderId}/lines"})
    public List<LineDto> lines(@PathVariable long orderId) {
        return orders.lines(orderId);
    }

    @RequestMapping("/{orderId}/audit")
    public List<AuditDto> audit(@PathVariable long orderId) {
        return orders.audit(orderId);
    }

    // @PatchMapping("/{orderId}")
    // public OrderDto patch(@PathVariable long orderId, @RequestBody Map<String, Object> changes) { ... }
}
