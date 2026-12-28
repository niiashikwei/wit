package com.acme.inventory.port;

import com.acme.inventory.domain.StockItem;
import java.util.List;
import java.util.Optional;

public interface StockRepository {
    Optional<StockItem> findBySku(String sku);

    List<StockItem> findLowStock(int threshold);

    void save(StockItem item);

    void deleteBySku(String sku);

    long count();
}
