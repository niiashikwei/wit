namespace Todo.Models;

public class Tag
{
    public int Id { get; set; }
    public string Label { get; set; }
}

public class TodoItem
{
    public int Id { get; set; }
    public string Title { get; set; }
    public bool IsDone { get; set; }
    public int ListId { get; set; }
    public DateTime? DueAt { get; set; }
    public int Priority { get; set; }
}

public class TodoItemTag
{
    public int ItemId { get; set; }
    public int TagId { get; set; }
}

public class TodoList
{
    public int Id { get; set; }
    public string Title { get; set; }
    public DateTime CreatedAt { get; set; }
}
