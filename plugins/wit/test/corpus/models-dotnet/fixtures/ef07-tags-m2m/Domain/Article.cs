namespace Publishing.Domain;

public class Article
{
    public int Id { get; set; }
    public string Title { get; set; } = "";
    public string Slug { get; set; } = "";
    public ICollection<Tag> Tags { get; set; } = new List<Tag>();
    public ICollection<ArticleAuthor> Authors { get; set; } = new List<ArticleAuthor>();
}
