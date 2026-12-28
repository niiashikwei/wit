import { Controller, Get } from '@nestjs/common';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';

@Controller()
export class EventsController {
  @MessagePattern({ cmd: 'get_user' })
  getUser(@Payload() data: { id: string }) {
    return data;
  }

  @EventPattern('user_created')
  onUserCreated(@Payload() data: unknown) {
    return data;
  }

  @Get('events/health')
  health() {
    return 'ok';
  }
}
