using System.Collections.Generic;

namespace Blogging.Models;

public class Blog
{
    public int BlogId { get; set; }
    public string Url { get; set; } = "";
    public int Rating { get; set; }

    public List<Post> Posts { get; } = new();

    public string Host => new Uri(Url).Host;

    private int _views;

    public void Touch() => _views++;
}
