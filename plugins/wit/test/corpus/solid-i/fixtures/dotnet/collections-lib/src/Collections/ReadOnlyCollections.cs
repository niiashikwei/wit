using System;
using System.Collections;
using System.Collections.Generic;

namespace Collections;

public sealed class ReadOnlyBag<T> : ICollection<T>
{
    private readonly List<T> _items;

    public ReadOnlyBag(IEnumerable<T> items) => _items = new List<T>(items);

    public int Count => _items.Count;

    public bool IsReadOnly => true;

    public void Add(T item) => throw new NotSupportedException("Collection is read-only.");

    public void Clear() => throw new NotSupportedException("Collection is read-only.");

    public bool Contains(T item) => _items.Contains(item);

    public void CopyTo(T[] array, int arrayIndex) => _items.CopyTo(array, arrayIndex);

    public bool Remove(T item) => throw new NotSupportedException("Collection is read-only.");

    public IEnumerator<T> GetEnumerator() => _items.GetEnumerator();

    IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
}

public class ImmutableArrayList<T> : IList<T>
{
    private readonly T[] _items;

    public ImmutableArrayList(T[] items) => _items = (T[])items.Clone();

    public T this[int index]
    {
        get => _items[index];
        set => throw new NotSupportedException();
    }

    public int Count => _items.Length;
    public bool IsReadOnly => true;
    public void Add(T item) => throw new NotSupportedException();
    public void Clear() => throw new NotSupportedException();
    public bool Contains(T item) => Array.IndexOf(_items, item) >= 0;
    public void CopyTo(T[] array, int arrayIndex) => _items.CopyTo(array, arrayIndex);
    public IEnumerator<T> GetEnumerator() => ((IEnumerable<T>)_items).GetEnumerator();
    public int IndexOf(T item) => Array.IndexOf(_items, item);
    public void Insert(int index, T item) => throw new NotSupportedException();
    public bool Remove(T item) => throw new NotSupportedException();
    public void RemoveAt(int index) => throw new NotSupportedException();
    IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
}

public class RingBuffer<T> : ICollection<T>
{
    private readonly T[] _buffer;
    private int _start;
    private int _count;

    public RingBuffer(int capacity) => _buffer = new T[capacity];

    public int Count => _count;
    public bool IsReadOnly => false;

    public void Add(T item)
    {
        _buffer[(_start + _count) % _buffer.Length] = item;
        if (_count == _buffer.Length) _start = (_start + 1) % _buffer.Length;
        else _count++;
    }

    public void Clear()
    {
        _start = 0;
        _count = 0;
    }

    public bool Contains(T item)
    {
        foreach (var x in this) if (EqualityComparer<T>.Default.Equals(x, item)) return true;
        return false;
    }

    public void CopyTo(T[] array, int arrayIndex)
    {
        foreach (var x in this) array[arrayIndex++] = x;
    }

    public bool Remove(T item) => throw new NotSupportedException("a ring buffer only drops its oldest item");

    public IEnumerator<T> GetEnumerator()
    {
        for (var i = 0; i < _count; i++) yield return _buffer[(_start + i) % _buffer.Length];
    }

    IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
}
