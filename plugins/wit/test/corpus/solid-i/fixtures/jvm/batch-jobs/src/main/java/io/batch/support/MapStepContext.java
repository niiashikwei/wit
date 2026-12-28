package io.batch.support;

import io.batch.spi.StepContext;
import java.util.HashMap;
import java.util.Map;

public class MapStepContext implements StepContext {
    private final String jobId;
    private final Map<String, Object> parameters;
    private final Map<String, Object> values = new HashMap<>();

    public MapStepContext(String jobId, Map<String, Object> parameters) {
        this.jobId = jobId;
        this.parameters = Map.copyOf(parameters);
    }

    @Override
    public String jobId() {
        return jobId;
    }

    @Override
    public Map<String, Object> parameters() {
        return parameters;
    }

    @Override
    public void put(String key, Object value) {
        values.put(key, value);
    }

    @Override
    public Object get(String key) {
        return values.get(key);
    }
}

class FrozenStepContext implements StepContext {
    private final Map<String, Object> parameters;

    FrozenStepContext(Map<String, Object> parameters) {
        this.parameters = parameters;
    }

    @Override
    public String jobId() {
        return "frozen";
    }

    @Override
    public Map<String, Object> parameters() {
        return parameters;
    }

    @Override
    public void put(String key, Object value) {
        throw new UnsupportedOperationException("frozen context");
    }

    @Override
    public Object get(String key) {
        return parameters.get(key);
    }
}
