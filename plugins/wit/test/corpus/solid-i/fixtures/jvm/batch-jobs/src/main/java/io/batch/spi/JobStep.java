package io.batch.spi;

public interface JobStep<I, O> {
    void open(StepContext context);

    O process(I item) throws Exception;

    void close();

    default String name() {
        return getClass().getSimpleName();
    }
}
