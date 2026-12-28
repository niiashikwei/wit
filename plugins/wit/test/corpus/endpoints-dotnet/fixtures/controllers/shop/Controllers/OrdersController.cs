using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Shop.Application.Orders;

namespace Shop.Api.Controllers
{
    /// <summary>
    /// Orders, served under both the versioned and the legacy prefix.
    /// </summary>
    [Route("api/v1/orders")]
    [Route("api/orders")]
    [ApiController]
    [Authorize]
    public sealed class OrdersController : ControllerBase
    {
        private readonly IOrderQueries _queries;
        private readonly IMediator _mediator;

        public OrdersController(IOrderQueries queries, IMediator mediator)
        {
            _queries = queries;
            _mediator = mediator;
        }

        [HttpGet]
        [ProducesResponseType(typeof(IEnumerable<OrderSummary>), StatusCodes.Status200OK)]
        public async Task<IActionResult> ListAsync()
        {
            var userId = User.FindFirst("sub")?.Value;
            return Ok(await _queries.GetOrdersFromUserAsync(userId));
        }

        [HttpGet("{orderId:guid}")]
        public async Task<ActionResult<Order>> GetByIdAsync(Guid orderId)
        {
            try
            {
                return await _queries.GetOrderAsync(orderId);
            }
            catch (KeyNotFoundException)
            {
                return NotFound();
            }
        }

        [HttpPost("{orderId:guid}/cancel")]
        public async Task<IActionResult> CancelAsync(Guid orderId, [FromHeader(Name = "x-requestid")] Guid requestId)
        {
            var ok = await _mediator.Send(new CancelOrderCommand(orderId), HttpContext.RequestAborted);
            return ok ? Ok() : BadRequest();
        }

        [HttpGet("/api/order-summaries")]
        public async Task<IActionResult> SummariesAsync([FromQuery] DateTime? since)
        {
            return Ok(await _queries.GetSummariesAsync(since ?? DateTime.UtcNow.AddDays(-30)));
        }

        [AcceptVerbs("PUT", "PATCH", Route = "{orderId:guid}/address")]
        public async Task<IActionResult> ChangeAddressAsync(Guid orderId, AddressDto address)
        {
            await _mediator.Send(new ChangeAddressCommand(orderId, address));
            return NoContent();
        }
    }
}
