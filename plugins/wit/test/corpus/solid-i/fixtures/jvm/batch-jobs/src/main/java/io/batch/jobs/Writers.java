package io.batch.jobs;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

public final class Writers {
    private Writers() {}

    public static final class CsvWriter implements io.batch.spi.Writer<String[]> {
        private final java.io.Writer out;
        private final List<String> pending = new ArrayList<>();

        public CsvWriter(java.io.Writer out) {
            this.out = out;
        }

        @Override
        public void write(List<? extends String[]> items) {
            for (String[] row : items) pending.add(String.join(",", row));
        }

        @Override
        public void flush() throws IOException {
            for (String line : pending) out.write(line + "\n");
            out.flush();
            pending.clear();
        }

        @Override
        public void rollback() {
            pending.clear();
        }
    }

    public static final class ElasticWriter implements io.batch.spi.Writer<Object> {
        private final List<Object> bulk = new ArrayList<>();

        @Override
        public void write(List<?> items) {
            bulk.addAll(items);
        }

        @Override
        public void flush() {
            System.out.println("bulk index " + bulk.size());
            bulk.clear();
        }

        @Override
        public void rollback() {
            throw new UnsupportedOperationException("Elasticsearch has no transactions");
        }
    }

    public static final class DevNullWriter implements io.batch.spi.Writer<Object> {
        @Override
        public void write(List<?> items) {
        }

        @Override
        public void flush() {
        }

        @Override
        public void rollback() {
        }
    }
}
