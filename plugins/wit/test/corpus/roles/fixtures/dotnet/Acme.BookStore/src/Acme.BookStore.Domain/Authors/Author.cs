using System;
using JetBrains.Annotations;
using Volo.Abp;
using Volo.Abp.Domain.Entities.Auditing;

namespace Acme.BookStore.Authors;

public class Author : FullAuditedAggregateRoot<Guid>
{
    public string Name { get; private set; }
    public DateTime BirthDate { get; set; }

    internal Author(Guid id, [NotNull] string name) : base(id)
    {
        Name = Check.NotNullOrWhiteSpace(name, nameof(name));
    }
}
