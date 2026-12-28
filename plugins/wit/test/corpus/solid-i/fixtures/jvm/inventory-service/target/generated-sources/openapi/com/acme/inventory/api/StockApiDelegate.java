package com.acme.inventory.api;

import java.util.List;
import javax.annotation.processing.Generated;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

@Generated(value = "org.openapitools.codegen.languages.SpringCodegen")
public interface StockApiDelegate {
    default ResponseEntity<List<String>> listSkus() {
        return new ResponseEntity<>(HttpStatus.NOT_IMPLEMENTED);
    }

    default ResponseEntity<Void> deleteSku(String sku) {
        return new ResponseEntity<>(HttpStatus.NOT_IMPLEMENTED);
    }
}

@Generated(value = "org.openapitools.codegen.languages.SpringCodegen")
class StockApiDelegateStub implements StockApiDelegate {
    @Override
    public ResponseEntity<List<String>> listSkus() {
        return ResponseEntity.ok(List.of("A-1", "B-2"));
    }

    @Override
    public ResponseEntity<Void> deleteSku(String sku) {
        throw new UnsupportedOperationException("Not implemented");
    }
}
