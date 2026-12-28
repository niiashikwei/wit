namespace Blogging.Models;

public class Post
{
    public int PostId { get; set; }
    public string Title { get; set; } = "";
    public string Content { get; set; } = "";

    public int BlogId { get; set; }
    public Blog Blog { get; set; } = null!;

    public static int MaxTitle { get; set; } = 200;
    public const string Kind = "post";
}
