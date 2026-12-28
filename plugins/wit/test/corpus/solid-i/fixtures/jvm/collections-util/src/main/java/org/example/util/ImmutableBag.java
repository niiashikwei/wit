package org.example.util;

import java.util.Collection;
import java.util.Iterator;
import java.util.List;

public final class ImmutableBag<E> implements Collection<E> {
    private final List<E> items;

    public ImmutableBag(List<E> items) {
        this.items = List.copyOf(items);
    }

    @Override public int size() { return items.size(); }
    @Override public boolean isEmpty() { return items.isEmpty(); }
    @Override public boolean contains(Object o) { return items.contains(o); }
    @Override public Iterator<E> iterator() { return items.iterator(); }
    @Override public Object[] toArray() { return items.toArray(); }
    @Override public <T> T[] toArray(T[] a) { return items.toArray(a); }
    @Override public boolean containsAll(Collection<?> c) { return items.containsAll(c); }
    @Override public boolean add(E e) { throw new UnsupportedOperationException(); }
    @Override public boolean remove(Object o) { throw new UnsupportedOperationException(); }
    @Override public boolean addAll(Collection<? extends E> c) { throw new UnsupportedOperationException(); }
    @Override public boolean removeAll(Collection<?> c) { throw new UnsupportedOperationException(); }
    @Override public boolean retainAll(Collection<?> c) { throw new UnsupportedOperationException(); }
    @Override public void clear() { throw new UnsupportedOperationException(); }
}
