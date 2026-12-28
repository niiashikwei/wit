package com.acme.ordering.web;

import com.acme.ordering.application.OrderApplicationService;
import com.acme.ordering.application.command.PlaceOrderCommand;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/orders")
public class OrderController {
    private final OrderApplicationService service;

    public OrderController(OrderApplicationService service) {
        this.service = service;
    }

    @PostMapping
    public String place(@RequestBody PlaceOrderCommand cmd) {
        return service.place(cmd).value().toString();
    }
}
