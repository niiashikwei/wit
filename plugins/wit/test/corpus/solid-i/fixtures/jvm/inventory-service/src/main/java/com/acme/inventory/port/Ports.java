package com.acme.inventory.port;

import com.acme.inventory.domain.StockItem;
import java.time.Instant;
import java.util.Collection;
import java.util.List;

public final class Ports {
    private Ports() {}

    public interface PriceFeed {
        long priceOf(String sku);

        List<Long> history(String sku, Instant since);

        void subscribe(String sku, java.util.function.LongConsumer listener);
    }

    public interface Reorderer {
        String placeOrder(String sku, int quantity);

        void cancelOrder(String orderId);

        String statusOf(String orderId);
    }

    public interface StockEvents {
        void lowStock(StockItem item);

        void outOfStock(StockItem item);

        void restocked(StockItem item, int added);
    }

    public interface Exporter {
        byte[] toCsv(Collection<StockItem> items);

        byte[] toXlsx(Collection<StockItem> items);

        default String contentType() {
            throw new UnsupportedOperationException("contentType is format-specific");
        }
    }
}
