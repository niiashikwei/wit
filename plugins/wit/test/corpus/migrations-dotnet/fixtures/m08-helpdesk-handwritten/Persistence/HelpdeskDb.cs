using Microsoft.EntityFrameworkCore;

namespace Helpdesk.Persistence;

public sealed class HelpdeskDb(DbContextOptions<HelpdeskDb> options) : DbContext(options)
{
    public DbSet<Ticket> Tickets => Set<Ticket>();
    public DbSet<Agent> Agents => Set<Agent>();
}

public sealed record Ticket(long Id, int QueueId, string Subject, string? Description, byte Status, int? AssigneeId);
public sealed record Agent(int Id, string Email);
