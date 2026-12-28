package com.acme.catalog;

import java.util.ArrayList;
import java.util.List;

public class ItemList<T> {
    protected final List<T> items = new ArrayList<>();

    public void add(T item) {
        items.add(item);
    }

    public boolean remove(T item) {
        return items.remove(item);
    }

    public void clear() {
        items.clear();
    }

    public T get(int index) {
        return items.get(index);
    }

    public int size() {
        return items.size();
    }
}
