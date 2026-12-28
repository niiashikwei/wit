package io.batch.jobs;

import io.batch.spi.JobListener;
import io.batch.spi.JobStep;
import io.batch.spi.Scheduler;
import io.batch.spi.StepContext;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class Steps {
    private Steps() {}

    public static final class UpperCaseStep implements JobStep<String, String> {
        private StepContext context;

        @Override
        public void open(StepContext context) {
            this.context = context;
        }

        @Override
        public String process(String item) {
            return item.toUpperCase(Locale.ROOT);
        }

        @Override
        public void close() {
        }
    }

    public static final class GeocodeStep implements JobStep<String, double[]> {
        private Map<String, double[]> cache;

        @Override
        public void open(StepContext context) {
            cache = new HashMap<>();
            context.put("geocoder", "nominatim");
        }

        @Override
        public double[] process(String address) {
            return cache.computeIfAbsent(address, a -> new double[] {a.hashCode() % 90, a.length() % 180});
        }

        @Override
        public void close() {
            cache.clear();
        }

        @Override
        public String name() {
            return "geocode";
        }
    }

    public abstract static class TransactionalStep<I, O> implements JobStep<I, O> {
        protected StepContext context;

        @Override
        public void open(StepContext context) {
            this.context = context;
        }

        @Override
        public void close() {
            throw new UnsupportedOperationException("subclasses commit or roll back");
        }
    }

    public static final class AuditListener implements JobListener {
        private final Logger log = LoggerFactory.getLogger(AuditListener.class);

        @Override
        public void beforeJob(String jobId) {
            log.info("job {} starting", jobId);
        }

        @Override
        public void afterJob(String jobId, boolean succeeded) {
            log.info("job {} finished: {}", jobId, succeeded);
        }

        @Override
        public void onSkip(String jobId, Object item, Throwable cause) {
        }

        @Override
        public void onRetry(String jobId, int attempt) {
        }
    }

    public static final class MetricsListener implements JobListener {
        private int skips;
        private int retries;

        @Override
        public void beforeJob(String jobId) {
            skips = 0;
            retries = 0;
        }

        @Override
        public void afterJob(String jobId, boolean succeeded) {
            System.out.printf("%s skips=%d retries=%d%n", jobId, skips, retries);
        }

        @Override
        public void onSkip(String jobId, Object item, Throwable cause) {
            skips++;
        }

        @Override
        public void onRetry(String jobId, int attempt) {
            retries++;
        }
    }

    public static final class QuartzScheduler implements Scheduler {
        private final Map<String, String> crons = new HashMap<>();

        @Override
        public String schedule(String jobName, String cron) {
            String id = jobName + "@" + cron;
            crons.put(id, cron);
            return id;
        }

        @Override
        public String scheduleOnce(String jobName, Instant at) {
            throw new UnsupportedOperationException("one-off triggers are not supported");
        }

        @Override
        public void cancel(String scheduleId) {
            crons.remove(scheduleId);
        }

        @Override
        public Duration untilNext(String scheduleId) {
            throw new IllegalStateException("Not implemented yet");
        }
    }

    public static final class ManualScheduler implements Scheduler {
        @Override
        public String schedule(String jobName, String cron) {
            return null;
        }

        @Override
        public String scheduleOnce(String jobName, Instant at) {
            return null;
        }

        @Override
        public void cancel(String scheduleId) {
        }

        @Override
        public Duration untilNext(String scheduleId) {
            return Duration.ZERO;
        }
    }
}
