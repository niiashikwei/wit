namespace Docs;

// public class Commented : Entity, IAggregateRoot { }
/// <summary>class Documented : IRepository&lt;Documented&gt;</summary>
public static class Samples
{
    public const string Quoted = "class Quoted : ValueObject { }";
    public const string Verbatim = @"public class Verbatim : AggregateRoot<Guid> { }";
}
