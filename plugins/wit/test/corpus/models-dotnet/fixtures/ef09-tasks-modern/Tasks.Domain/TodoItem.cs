namespace Tasks.Domain;

public enum PriorityLevel : byte
{
    Low,
    Normal,
    High,
}

public class TodoItem
{
    public int Id { get; set; }
    public Guid ListId { get; set; }
    public TodoList List { get; set; } = null!;
    public string Note { get; set; } = "";
    public PriorityLevel Priority { get; set; }
    public bool Done { get; set; }
    public DateTime? DueAt { get; set; }
    public int? LabelId { get; set; }
    public Label? Label { get; set; }
}

public class Label
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Color { get; set; } = "#999999";
}
