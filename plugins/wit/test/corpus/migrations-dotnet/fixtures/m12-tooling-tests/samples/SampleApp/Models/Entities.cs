namespace SampleApp.Models;

public class AuditEntry
{
    public long Id { get; set; }
    public string Table { get; set; }
    public string Key { get; set; }
    public DateTime At { get; set; }
}

public class Note
{
    public int Id { get; set; }
    public string Text { get; set; }
    public DateTime UpdatedAt { get; set; }
}
