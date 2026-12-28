package io.batch.spi;

import java.util.List;

public interface Writer<T> {
    void write(List<? extends T> items) throws Exception;

    void flush() throws Exception;

    void rollback();
}
