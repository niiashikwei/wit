using System;
using Volo.Abp.Domain.Entities;

namespace Acme.BookStore.Books;

public class BookComment : Entity<Guid>
{
    public Guid BookId { get; set; }
    public string Text { get; set; }
}
