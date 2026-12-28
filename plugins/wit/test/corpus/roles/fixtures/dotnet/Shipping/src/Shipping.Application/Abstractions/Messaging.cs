namespace Shipping.Application.Abstractions;

public interface ICommand { }

public interface ICommandHandler<in TCommand> where TCommand : ICommand
{
    Task Handle(TCommand command, CancellationToken ct);
}

public interface IApplicationService { }
