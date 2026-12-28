using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;

namespace Collections
{
    public struct RangeEnumerator : IEnumerator<int>
    {
        private readonly int _end;
        private int _current;

        public RangeEnumerator(int start, int end)
        {
            _current = start - 1;
            _end = end;
        }

        public int Current => _current;

        object IEnumerator.Current => Current;

        public bool MoveNext() => ++_current < _end;

        public void Reset() => throw new NotSupportedException();

        public void Dispose() { }
    }

    public sealed class LineEnumerator : IEnumerator<string>
    {
        private readonly TextReader _reader;
        private string? _current;

        public LineEnumerator(TextReader reader) => _reader = reader;

        public string Current => _current ?? throw new InvalidOperationException();

        object IEnumerator.Current => Current;

        public bool MoveNext()
        {
            _current = _reader.ReadLine();
            return _current is not null;
        }

        public void Reset()
        {
            throw new NotImplementedException();
        }

        public void Dispose() => _reader.Dispose();
    }

    public sealed class ArrayEnumerator<T> : IEnumerator<T>
    {
        private readonly T[] _items;
        private int _index = -1;

        public ArrayEnumerator(T[] items) => _items = items;

        public T Current => _items[_index];
        object? IEnumerator.Current => Current;
        public bool MoveNext() => ++_index < _items.Length;
        public void Reset() => _index = -1;
        public void Dispose() { }
    }
}
