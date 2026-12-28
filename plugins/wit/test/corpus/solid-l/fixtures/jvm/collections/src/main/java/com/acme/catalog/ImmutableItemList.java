package com.acme.catalog;

import java.util.Collection;

/** A view that callers may read but never change. */
public final class ImmutableItemList<T> extends ItemList<T> {

    public ImmutableItemList(Collection<T> source) {
        items.addAll(source);
    }

    @Override
    public void add(T item) {
        throw new UnsupportedOperationException("immutable list");
    }

    @Override
    public boolean remove(T item) {
        throw new UnsupportedOperationException("immutable list");
    }

    @Override
    public void clear() {
        throw new UnsupportedOperationException();
    }

    @Override
    public T get(int index) {
        if (index < 0) {
            throw new IndexOutOfBoundsException(index);
        }
        return super.get(index);
    }
}
