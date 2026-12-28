namespace Blogging.Models;

public class Blog
{
    public int BlogId { get; set; }
    public string Url { get; set; }
    public int? Rating { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class Post
{
    public int PostId { get; set; }
    public string? Headline { get; set; }
    public string? Content { get; set; }
    public int BlogId { get; set; }
}
