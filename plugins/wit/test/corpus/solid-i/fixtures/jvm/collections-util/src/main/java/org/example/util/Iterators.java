package org.example.util;

import java.util.Iterator;
import java.util.NoSuchElementException;
import java.util.function.Predicate;

public final class Iterators {
    private Iterators() {}

    /** Iterates over an int range; it cannot remove anything. */
    public static final class RangeIterator implements Iterator<Integer> {
        private int next;
        private final int end;

        public RangeIterator(int start, int end) {
            this.next = start;
            this.end = end;
        }

        @Override
        public boolean hasNext() {
            return next < end;
        }

        @Override
        public Integer next() {
            if (next >= end) throw new NoSuchElementException();
            return next++;
        }

        @Override
        public void remove() {
            throw new UnsupportedOperationException("remove");
        }
    }

    public static final class FilteringIterator<T> implements Iterator<T> {
        private final Iterator<T> inner;
        private final Predicate<T> keep;
        private T pending;
        private boolean ready;

        public FilteringIterator(Iterator<T> inner, Predicate<T> keep) {
            this.inner = inner;
            this.keep = keep;
        }

        @Override
        public boolean hasNext() {
            while (!ready && inner.hasNext()) {
                T t = inner.next();
                if (keep.test(t)) {
                    pending = t;
                    ready = true;
                }
            }
            return ready;
        }

        @Override
        public T next() {
            if (!hasNext()) throw new NoSuchElementException();
            ready = false;
            return pending;
        }
    }

    public static <T> Iterator<T> once(T value) {
        return new Iterator<T>() {
            private boolean done;

            @Override
            public boolean hasNext() {
                return !done;
            }

            @Override
            public T next() {
                done = true;
                return value;
            }

            @Override
            public void remove() {
                throw new UnsupportedOperationException();
            }
        };
    }
}
