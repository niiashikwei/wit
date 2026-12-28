package com.acme.inventory.adapter;

import com.acme.inventory.domain.StockItem;
import com.acme.inventory.port.StockRepository;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;

/** Seed data for demos, read from a CSV export. */
public class CsvStockRepository implements StockRepository {
    private final List<StockItem> items;

    public CsvStockRepository(Path file) {
        try {
            this.items = Files.readAllLines(file).stream().skip(1).map(l -> l.split(","))
                    .map(c -> new StockItem(c[0], c[1], Integer.parseInt(c[2]), Long.parseLong(c[3]))).toList();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public Optional<StockItem> findBySku(String sku) {
        return items.stream().filter(i -> i.sku().equals(sku)).findFirst();
    }

    @Override
    public List<StockItem> findLowStock(int threshold) {
        return items.stream().filter(i -> i.quantity() < threshold).toList();
    }

    @Override
    public void save(StockItem item) {
        throw new UnsupportedOperationException("CSV seed data is read-only");
    }

    @Override
    public void deleteBySku(String sku) {
        throw new UnsupportedOperationException("CSV seed data is read-only");
    }

    @Override
    public long count() {
        return items.size();
    }
}
