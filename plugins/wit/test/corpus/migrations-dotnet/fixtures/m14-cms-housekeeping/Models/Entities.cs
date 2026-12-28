namespace Cms.Core.Models;

public class Page
{
    public int Id { get; set; }
    public string Slug { get; set; }
    public string Title { get; set; }
    public string? Body { get; set; }
    public DateTime? PublishedAt { get; set; }
}

public class PageTag
{
    public int PagesId { get; set; }
    public int TagsId { get; set; }
    public int Id { get; set; }
}

public class Tag
{
    public int Id { get; set; }
    public string Name { get; set; }
}
