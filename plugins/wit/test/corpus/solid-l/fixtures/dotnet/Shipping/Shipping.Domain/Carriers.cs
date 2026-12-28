using System;

namespace Shipping.Domain;

public sealed record Parcel(string Id, decimal WeightKg);

public abstract class Carrier
{
    public abstract decimal Quote(Parcel parcel);

    public virtual void Track(Parcel parcel)
    {
        Console.WriteLine($"tracking {parcel.Id} with {GetType().Name}");
    }

    public virtual void Cancel(Parcel parcel)
    {
        Console.WriteLine($"cancelled {parcel.Id}");
    }
}

public interface IRefundable
{
    void Refund(Parcel parcel)
    {
        Console.WriteLine($"refunded {parcel.Id}");
    }
}

public class PostalCarrier : Carrier
{
    public override decimal Quote(Parcel parcel) => throw new NotImplementedException();

    public override void Track(Parcel parcel)
    {
    }

    public override void Cancel(Parcel parcel) => throw new NotSupportedException("postal items cannot be recalled");
}

public class DroneCarrier : Carrier
{
    public override decimal Quote(Parcel parcel) => parcel.WeightKg * 4.5m;

    public override void Track(Parcel parcel) => throw new NotImplementedException("tracking");
}

public class PickupCarrier : Carrier, IRefundable
{
    public override decimal Quote(Parcel parcel) => 0m;

    public void Refund(Parcel parcel) => throw new NotSupportedException();
}
