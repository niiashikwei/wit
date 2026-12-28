using System.Collections.Generic;
using Volo.Abp.Domain.Values;

namespace Acme.BookStore.Books;

public class Isbn : ValueObject
{
    public string Value { get; }

    public Isbn(string value) => Value = value;

    protected override IEnumerable<object> GetAtomicValues()
    {
        yield return Value;
    }
}
