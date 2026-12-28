using System;
using System.Threading.Tasks;
using Volo.Abp.Domain.Services;

namespace Acme.BookStore.Authors;

public class AuthorManager : DomainService
{
    private readonly IAuthorRepository _authorRepository;

    public AuthorManager(IAuthorRepository authorRepository)
    {
        _authorRepository = authorRepository;
    }

    public async Task<Author> CreateAsync(string name, DateTime birthDate)
    {
        return new Author(GuidGenerator.Create(), name);
    }
}
