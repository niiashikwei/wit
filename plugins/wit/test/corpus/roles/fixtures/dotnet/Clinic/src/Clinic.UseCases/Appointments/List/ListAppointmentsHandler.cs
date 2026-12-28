using Ardalis.Result;
using Ardalis.SharedKernel;

namespace Clinic.UseCases.Appointments.List;

public record ListAppointmentsQuery(Guid ScheduleId) : IQuery<Result<IEnumerable<AppointmentDto>>>;

public class ListAppointmentsHandler : IQueryHandler<ListAppointmentsQuery, Result<IEnumerable<AppointmentDto>>>
{
    public Task<Result<IEnumerable<AppointmentDto>>> Handle(ListAppointmentsQuery request, CancellationToken cancellationToken)
        => Task.FromResult(Result.Success(Enumerable.Empty<AppointmentDto>()));
}
