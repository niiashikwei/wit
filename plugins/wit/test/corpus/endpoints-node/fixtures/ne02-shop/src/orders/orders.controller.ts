import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  @Get()
  @ApiOkResponse({ description: 'GET /orders lists orders' })
  list() {
    return [];
  }

  @Get(':orderId')
  get(@Param('orderId') id: string) {
    return { id };
  }

  @Post()
  place() {
    return { placed: true };
  }

  @Post(':orderId/cancel')
  @HttpCode(200)
  cancel(@Param('orderId') id: string) {
    return { id, cancelled: true };
  }

  @Delete(':orderId')
  remove(@Param('orderId') id: string) {
    return { id };
  }
}
