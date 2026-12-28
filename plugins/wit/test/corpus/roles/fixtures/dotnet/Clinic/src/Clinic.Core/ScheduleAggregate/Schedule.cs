using Ardalis.GuardClauses;
using Ardalis.SharedKernel;

namespace Clinic.Core.ScheduleAggregate;

public class Schedule : EntityBase<Guid>, IAggregateRoot
{
    public int ClinicId { get; private set; }
    private readonly List<Appointment> _appointments = new();
    public IEnumerable<Appointment> Appointments => _appointments.AsReadOnly();

    public DateTimeOffsetRange DateRange { get; private set; }
}
