namespace Events.Api.Models;

public class Event
{
    public Guid Id { get; set; }
    public string Title { get; set; }
    public DateTime StartsAt { get; set; }
    public DateTime EndsAt { get; set; }
    public int MaxAttendees { get; set; }
    public string? StreamUrl { get; set; }
}

public class Session
{
    public int Id { get; set; }
    public Guid EventId { get; set; }
    public int SpeakerId { get; set; }
    public string Title { get; set; }
}

public class Speaker
{
    public int Id { get; set; }
    public string FullName { get; set; }
    public string? Bio { get; set; }
}

public class Ticket
{
    public long Id { get; set; }
    public Guid EventId { get; set; }
    public string Holder { get; set; }
    public string? Seat { get; set; }
    public decimal Price { get; set; }
}
