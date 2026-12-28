using System;
using Volo.Abp.EventBus;

namespace Acme.BookStore.Books;

[EventName("Acme.BookStore.Book.Created")]
public class BookCreatedEto : EtoBase
{
    public Guid Id { get; set; }
}
