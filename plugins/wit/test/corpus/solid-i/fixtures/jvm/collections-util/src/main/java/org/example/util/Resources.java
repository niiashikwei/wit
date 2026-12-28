package org.example.util;

import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.Callable;

public class Resources {
    public static class Closer implements Closeable {
        private final Deque<Closeable> stack = new ArrayDeque<>();

        public <C extends Closeable> C register(C c) {
            stack.push(c);
            return c;
        }

        @Override
        public void close() throws IOException {
            while (!stack.isEmpty()) stack.pop().close();
        }
    }

    public static class ByLength implements Comparator<String> {
        @Override
        public int compare(String a, String b) {
            return Integer.compare(a.length(), b.length());
        }
    }

    public static class CountingStream extends InputStream {
        private final InputStream in;
        private long count;

        public CountingStream(InputStream in) {
            this.in = in;
        }

        @Override
        public int read() throws IOException {
            int b = in.read();
            if (b >= 0) count++;
            return b;
        }

        @Override
        public synchronized void reset() throws IOException {
            throw new UnsupportedOperationException("mark/reset not supported");
        }
    }

    public static class ReadOnlyEntry<K, V> implements Map.Entry<K, V> {
        private final K key;
        private final V value;

        public ReadOnlyEntry(K key, V value) {
            this.key = key;
            this.value = value;
        }

        @Override
        public K getKey() {
            return key;
        }

        @Override
        public V getValue() {
            return value;
        }

        @Override
        public V setValue(V value) {
            throw new UnsupportedOperationException("read-only entry");
        }
    }

    public static class Once<T> implements Callable<T>, AutoCloseable {
        private final Callable<T> inner;
        private T result;
        private boolean done;

        public Once(Callable<T> inner) {
            this.inner = inner;
        }

        @Override
        public synchronized T call() throws Exception {
            if (!done) {
                result = inner.call();
                done = true;
            }
            return result;
        }

        @Override
        public void close() {
        }
    }
}
