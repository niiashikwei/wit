package io.batch.spi;

import java.util.Map;

public interface StepContext {
    String jobId();

    Map<String, Object> parameters();

    void put(String key, Object value);

    Object get(String key);
}
