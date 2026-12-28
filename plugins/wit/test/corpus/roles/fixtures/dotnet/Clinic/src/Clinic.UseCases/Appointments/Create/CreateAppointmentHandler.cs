using Ardalis.Result;
using Ardalis.SharedKernel;
using Clinic.Core.ScheduleAggregate;

namespace Clinic.UseCases.Appointments.Create;

public record CreateAppointmentCommand(Guid ScheduleId, int ClientId) : ICommand<Result<Guid>>;

public class CreateAppointmentHandler(IRepository<Schedule> repository)
    : ICommandHandler<CreateAppointmentCommand, Result<Guid>>
{
    public async Task<Result<Guid>> Handle(CreateAppointmentCommand request, CancellationToken cancellationToken)
    {
        var schedule = await repository.GetByIdAsync(request.ScheduleId, cancellationToken);
        return Guid.NewGuid();
    }
}
