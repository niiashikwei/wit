namespace Ordering.API.Application.Commands;

using MediatR;
using Ordering.Domain.AggregatesModel.OrderAggregate;

public class CreateOrderCommandHandler
    : IRequestHandler<CreateOrderCommand, bool>
{
    private readonly IOrderRepository _orderRepository;

    public CreateOrderCommandHandler(IOrderRepository orderRepository)
    {
        _orderRepository = orderRepository;
    }

    public async Task<bool> Handle(CreateOrderCommand message, CancellationToken cancellationToken)
    {
        return await _orderRepository.UnitOfWork.SaveEntitiesAsync(cancellationToken);
    }
}
