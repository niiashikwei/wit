package com.acme.inventory.adapter;

import com.acme.inventory.domain.StockItem;
import com.acme.inventory.port.StockRepository;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

class InMemoryStockRepository implements StockRepository {
    final Map<String, StockItem> items = new HashMap<>();

    @Override
    public Optional<StockItem> findBySku(String sku) {
        return Optional.ofNullable(items.get(sku));
    }

    @Override
    public List<StockItem> findLowStock(int threshold) {
        throw new UnsupportedOperationException("not needed by these tests");
    }

    @Override
    public void save(StockItem item) {
        items.put(item.sku(), item);
    }

    @Override
    public void deleteBySku(String sku) {
        throw new UnsupportedOperationException();
    }

    @Override
    public long count() {
        return items.size();
    }
}
