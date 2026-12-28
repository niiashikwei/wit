using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;

namespace Acme.BookStore.Authors;

[Authorize]
public class AuthorAppService : BookStoreAppService, IAuthorAppService
{
    private readonly IAuthorRepository _authorRepository;
    private readonly AuthorManager _authorManager;

    public AuthorAppService(IAuthorRepository authorRepository, AuthorManager authorManager)
    {
        _authorRepository = authorRepository;
        _authorManager = authorManager;
    }
}
