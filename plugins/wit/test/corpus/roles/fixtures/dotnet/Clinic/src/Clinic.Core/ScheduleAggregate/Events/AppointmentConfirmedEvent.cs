using Ardalis.SharedKernel;

namespace Clinic.Core.ScheduleAggregate.Events;

public class AppointmentConfirmedEvent : DomainEventBase
{
    public Guid AppointmentId { get; init; }
}

internal class AppointmentConfirmedHandler : INotificationHandler<AppointmentConfirmedEvent>
{
    public Task Handle(AppointmentConfirmedEvent e, CancellationToken ct) => Task.CompletedTask;
}
