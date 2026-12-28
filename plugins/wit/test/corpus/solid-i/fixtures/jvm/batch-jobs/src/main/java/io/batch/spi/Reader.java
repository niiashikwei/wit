package io.batch.spi;

import java.util.List;

public interface Reader<T> extends AutoCloseable {
    T read() throws Exception;

    List<T> readChunk(int size) throws Exception;

    void skip(long n) throws Exception;

    long position();
}
