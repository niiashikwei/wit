using Ardalis.SharedKernel;

namespace Clinic.Core.ScheduleAggregate;

public class Appointment : EntityBase<Guid>
{
    public Guid ScheduleId { get; private set; }
    public int ClientId { get; private set; }
    public DateTimeOffsetRange TimeRange { get; private set; }
}
