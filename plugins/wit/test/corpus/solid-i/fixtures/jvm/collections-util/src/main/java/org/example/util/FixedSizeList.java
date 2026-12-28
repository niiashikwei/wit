package org.example.util;

import java.util.Arrays;
import java.util.Collection;
import java.util.Iterator;
import java.util.List;
import java.util.ListIterator;
import java.util.AbstractList;
import java.util.RandomAccess;

/** A list over an array whose size never changes, as Arrays.asList gives. */
public class FixedSizeList<E> extends AbstractList<E> implements RandomAccess {
    private final E[] items;

    public FixedSizeList(E[] items) {
        this.items = items;
    }

    @Override
    public E get(int index) {
        return items[index];
    }

    @Override
    public E set(int index, E element) {
        E old = items[index];
        items[index] = element;
        return old;
    }

    @Override
    public int size() {
        return items.length;
    }

    @Override
    public boolean add(E e) {
        throw new UnsupportedOperationException();
    }
}
