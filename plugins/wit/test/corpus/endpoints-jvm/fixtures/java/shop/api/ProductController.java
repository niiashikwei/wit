package com.example.shop.api;

import java.net.URI;
import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/**
 * Handles GET /api/v1/products and the product's reviews.
 */
@RestController
@RequestMapping("/api/v1/products")
public class ProductController {

    private final ProductService products;

    public ProductController(ProductService products) {
        this.products = products;
    }

    @GetMapping
    public List<ProductDto> list(@RequestParam(defaultValue = "0") int page) {
        return products.page(page);
    }

    @Operation(summary = "GET /api/v1/products/{id}: one product")
    @GetMapping("/{id}")
    public ProductDto get(@PathVariable long id) {
        return products.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN') and #dto.price > 0")
    public ResponseEntity<ProductDto> create(@RequestBody ProductDto dto) {
        ProductDto saved = products.create(dto);
        return ResponseEntity.created(URI.create("/api/v1/products/" + saved.id())).body(saved);
    }

    @PutMapping("/{id}")
    public ProductDto replace(@PathVariable long id, @RequestBody ProductDto dto) {
        return products.replace(id, dto);
    }

    @PatchMapping("/{id}")
    public ProductDto patch(@PathVariable long id, @RequestBody java.util.Map<String, Object> changes) {
        return products.patch(id, changes);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long id) {
        products.delete(id);
    }

    @GetMapping("/{id}/reviews")
    public List<ReviewDto> reviews(@PathVariable long id) {
        return products.reviews(id);
    }

    @PostMapping(path = "/{id}/reviews", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ReviewDto addReview(@PathVariable long id, @RequestBody ReviewDto review) {
        return products.addReview(id, review);
    }

    @GetMapping(value = "/search", params = "q")
    public List<ProductDto> search(@RequestParam("q") String q) {
        return products.search(q);
    }

    @RequestMapping(value = "/{id}", method = RequestMethod.HEAD)
    public ResponseEntity<Void> exists(@PathVariable long id) {
        return products.exists(id) ? ResponseEntity.ok().build() : ResponseEntity.notFound().build();
    }

    @ExceptionHandler(ProductNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public ErrorDto notFound(ProductNotFoundException e) {
        return new ErrorDto(e.getMessage());
    }
}
