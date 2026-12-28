package com.acme.inventory.adapter;

import com.acme.inventory.domain.StockItem;
import com.acme.inventory.port.Ports;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.LongConsumer;
import org.apache.commons.lang3.NotImplementedException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class Feeds {

    public static class StaticPriceFeed implements Ports.PriceFeed {
        private final Map<String, Long> prices = new HashMap<>();

        @Override
        public long priceOf(String sku) {
            return prices.getOrDefault(sku, 0L);
        }

        @Override
        public List<Long> history(String sku, Instant since) {
            throw new NotImplementedException("no history for static prices");
        }

        @Override
        public void subscribe(String sku, LongConsumer listener) {
        }
    }

    public static class MarketPriceFeed implements Ports.PriceFeed {
        private final Map<String, List<Long>> ticks = new HashMap<>();
        private final Map<String, List<LongConsumer>> listeners = new HashMap<>();

        @Override
        public long priceOf(String sku) {
            List<Long> t = ticks.getOrDefault(sku, List.of());
            return t.isEmpty() ? 0 : t.get(t.size() - 1);
        }

        @Override
        public List<Long> history(String sku, Instant since) {
            return new ArrayList<>(ticks.getOrDefault(sku, List.of()));
        }

        @Override
        public void subscribe(String sku, LongConsumer listener) {
            listeners.computeIfAbsent(sku, k -> new ArrayList<>()).add(listener);
        }
    }

    public static class EmailReorderer implements Ports.Reorderer {
        private final Logger log = LoggerFactory.getLogger(EmailReorderer.class);
        private int next = 1;

        @Override
        public String placeOrder(String sku, int quantity) {
            String id = "PO-" + next++;
            log.info("emailing supplier: {} x {} ({})", quantity, sku, id);
            return id;
        }

        @Override
        public void cancelOrder(String orderId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public String statusOf(String orderId) {
            throw new UnsupportedOperationException();
        }
    }

    public static class EdiReorderer implements Ports.Reorderer {
        private final Map<String, String> status = new HashMap<>();

        @Override
        public String placeOrder(String sku, int quantity) {
            String id = "EDI-" + sku + "-" + quantity;
            status.put(id, "SENT");
            return id;
        }

        @Override
        public void cancelOrder(String orderId) {
            if (!status.containsKey(orderId)) {
                throw new UnsupportedOperationException("unknown order " + orderId);
            }
            status.put(orderId, "CANCELLED");
        }

        @Override
        public String statusOf(String orderId) {
            return status.getOrDefault(orderId, "UNKNOWN");
        }
    }

    public static class LoggingStockEvents implements Ports.StockEvents {
        private final Logger log = LoggerFactory.getLogger(LoggingStockEvents.class);

        @Override
        public void lowStock(StockItem item) {
            log.warn("low stock: {}", item.sku());
        }

        @Override
        public void outOfStock(StockItem item) {
            log.error("out of stock: {}", item.sku());
        }

        @Override
        public void restocked(StockItem item, int added) {
        }
    }

    public static class NoOpStockEvents implements Ports.StockEvents {
        @Override
        public void lowStock(StockItem item) {}

        @Override
        public void outOfStock(StockItem item) {}

        @Override
        public void restocked(StockItem item, int added) {}
    }

    public static class CsvExporter implements Ports.Exporter {
        @Override
        public byte[] toCsv(Collection<StockItem> items) {
            StringBuilder sb = new StringBuilder("sku,name,quantity\n");
            for (StockItem i : items) sb.append(i.sku()).append(',').append(i.name()).append(',').append(i.quantity()).append('\n');
            return sb.toString().getBytes();
        }

        @Override
        public byte[] toXlsx(Collection<StockItem> items) {
            throw new RuntimeException("Not implemented");
        }

        @Override
        public String contentType() {
            return "text/csv";
        }
    }
}
