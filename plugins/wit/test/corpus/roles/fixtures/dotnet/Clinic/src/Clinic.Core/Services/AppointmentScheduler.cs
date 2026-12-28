using Clinic.Core.Interfaces;
using Clinic.Core.ScheduleAggregate;

namespace Clinic.Core.Services;

public class AppointmentScheduler : IDomainService
{
    public bool Fits(Schedule schedule, Appointment appointment) => true;
}
