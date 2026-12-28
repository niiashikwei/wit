package io.batch.jobs;

import io.batch.spi.Reader;
import java.io.BufferedReader;
import java.io.IOException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;

public final class Readers {
    private Readers() {}

    public static final class LineReader implements Reader<String> {
        private final BufferedReader in;
        private long position;

        public LineReader(BufferedReader in) {
            this.in = in;
        }

        @Override
        public String read() throws IOException {
            String line = in.readLine();
            if (line != null) position++;
            return line;
        }

        @Override
        public List<String> readChunk(int size) throws IOException {
            List<String> out = new ArrayList<>(size);
            for (String l; out.size() < size && (l = read()) != null; ) out.add(l);
            return out;
        }

        @Override
        public void skip(long n) throws IOException {
            for (long i = 0; i < n && read() != null; i++) {}
        }

        @Override
        public long position() {
            return position;
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }

    public static final class CursorReader implements Reader<Object[]> {
        private final ResultSet rs;
        private long position;

        public CursorReader(Connection c, String sql) throws Exception {
            PreparedStatement ps = c.prepareStatement(sql);
            this.rs = ps.executeQuery();
        }

        @Override
        public Object[] read() throws Exception {
            if (!rs.next()) return null;
            position++;
            Object[] row = new Object[rs.getMetaData().getColumnCount()];
            for (int i = 0; i < row.length; i++) row[i] = rs.getObject(i + 1);
            return row;
        }

        @Override
        public List<Object[]> readChunk(int size) throws Exception {
            List<Object[]> out = new ArrayList<>();
            for (Object[] r; out.size() < size && (r = read()) != null; ) out.add(r);
            return out;
        }

        @Override
        public void skip(long n) {
            throw new UnsupportedOperationException("a forward-only cursor cannot skip");
        }

        @Override
        public long position() {
            return position;
        }

        @Override
        public void close() throws Exception {
            rs.close();
        }
    }

    public static final class KafkaReader implements Reader<byte[]> {
        private final java.util.Queue<byte[]> buffer = new java.util.ArrayDeque<>();

        @Override
        public byte[] read() {
            return buffer.poll();
        }

        @Override
        public List<byte[]> readChunk(int size) {
            List<byte[]> out = new ArrayList<>();
            while (out.size() < size && !buffer.isEmpty()) out.add(buffer.poll());
            return out;
        }

        @Override
        public void skip(long n) {
            // TODO seek the consumer
        }

        @Override
        public long position() {
            throw new UnsupportedOperationException("not implemented");
        }

        @Override
        public void close() {
            buffer.clear();
        }
    }
}
