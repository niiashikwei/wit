package com.example.shop.client;

import java.util.List;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;

@FeignClient(name = "inventory", path = "/api/inventory")
public interface InventoryClient {

    @GetMapping
    List<StockDto> all();

    @GetMapping("/{sku}")
    StockDto stock(@PathVariable("sku") String sku);

    @PostMapping("/reserve")
    ReservationDto reserve(@RequestBody ReserveRequest request);

    @DeleteMapping("/reserve/{id}")
    void release(@PathVariable("id") String id);

    @RequestMapping(method = RequestMethod.PUT, value = "/{sku}/stock")
    StockDto setStock(@PathVariable("sku") String sku, @RequestBody StockDto stock);
}
