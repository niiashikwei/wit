namespace Publishing.Domain;

public class Author
{
    public int Id { get; set; }
    public string Handle { get; set; } = "";
    public ICollection<ArticleAuthor> Articles { get; set; } = new List<ArticleAuthor>();
}

public class ArticleAuthor
{
    public int ArticleId { get; set; }
    public int AuthorId { get; set; }
    public int Position { get; set; }
    public Article Article { get; set; } = null!;
    public Author Author { get; set; } = null!;
}
