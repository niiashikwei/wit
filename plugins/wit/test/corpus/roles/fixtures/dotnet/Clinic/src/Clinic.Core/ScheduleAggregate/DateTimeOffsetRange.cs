using CSharpFunctionalExtensions;

namespace Clinic.Core.ScheduleAggregate;

public class DateTimeOffsetRange : ValueObject
{
    public DateTimeOffset Start { get; private set; }
    public DateTimeOffset End { get; private set; }

    protected override IEnumerable<IComparable> GetEqualityComponents()
    {
        yield return Start;
        yield return End;
    }
}
