package com.acme.inventory.adapter;

import com.acme.inventory.domain.StockItem;
import com.acme.inventory.port.StockRepository;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class JdbcStockRepository implements StockRepository {
    private final JdbcTemplate jdbc;

    public JdbcStockRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<StockItem> findBySku(String sku) {
        return jdbc.query("select sku, name, quantity, price_cents from stock where sku = ?",
                (rs, i) -> new StockItem(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getLong(4)), sku).stream().findFirst();
    }

    @Override
    public List<StockItem> findLowStock(int threshold) {
        return jdbc.query("select sku, name, quantity, price_cents from stock where quantity < ?",
                (rs, i) -> new StockItem(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getLong(4)), threshold);
    }

    @Override
    public void save(StockItem item) {
        jdbc.update("merge into stock (sku, name, quantity, price_cents) key (sku) values (?, ?, ?, ?)",
                item.sku(), item.name(), item.quantity(), item.priceCents());
    }

    @Override
    public void deleteBySku(String sku) {
        jdbc.update("delete from stock where sku = ?", sku);
    }

    @Override
    public long count() {
        Long n = jdbc.queryForObject("select count(*) from stock", Long.class);
        return n == null ? 0 : n;
    }
}
