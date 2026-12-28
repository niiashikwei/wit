package com.acme.io;

import java.io.ByteArrayOutputStream;
import java.util.AbstractList;
import java.util.Map;

public class BufferedSink {
    protected final ByteArrayOutputStream buffer = new ByteArrayOutputStream();

    public void write(byte[] bytes) {
        buffer.writeBytes(bytes);
    }

    public void flush() {
        buffer.reset();
    }

    @Override
    public String toString() {
        return "BufferedSink[" + buffer.size() + "]";
    }
}

class NullSink extends BufferedSink {
    @Override
    public void write(byte[] bytes) {
    }

    @Override
    public String toString() {
        return "Null" + super.toString();
    }
}

class Config {
    private final Map<String, String> values = new java.util.HashMap<>();

    public String get(String key) {
        return values.get(key);
    }

    public void set(String key, String value) {
        values.put(key, value);
    }
}

class ReadOnlyConfig extends Config {
    @Override
    public void set(String key, String value) {
        throw new UnsupportedOperationException("config is read-only at runtime");
    }
}

class FixedList<E> extends AbstractList<E> {
    private final Object[] slots;

    FixedList(int n) {
        slots = new Object[n];
    }

    @Override
    @SuppressWarnings("unchecked")
    public E get(int i) {
        return (E) slots[i];
    }

    @Override
    public int size() {
        return slots.length;
    }

    @Override
    public boolean add(E e) {
        throw new UnsupportedOperationException("fixed size");
    }
}

class SnapshotList<E> extends java.util.ArrayList<E> {
    @Override
    public boolean add(E e) {
        throw new UnsupportedOperationException("snapshots are immutable");
    }
}
