package io.batch.spi;

import java.time.Duration;
import java.time.Instant;

public interface Scheduler {
    String schedule(String jobName, String cron);

    String scheduleOnce(String jobName, Instant at);

    void cancel(String scheduleId);

    Duration untilNext(String scheduleId);
}
