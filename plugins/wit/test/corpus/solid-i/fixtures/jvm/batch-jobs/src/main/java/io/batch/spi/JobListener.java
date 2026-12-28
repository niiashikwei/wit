package io.batch.spi;

public interface JobListener {
    void beforeJob(String jobId);

    void afterJob(String jobId, boolean succeeded);

    void onSkip(String jobId, Object item, Throwable cause);

    void onRetry(String jobId, int attempt);
}
