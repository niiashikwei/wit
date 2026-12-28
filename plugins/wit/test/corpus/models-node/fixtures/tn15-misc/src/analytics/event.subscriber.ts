import { EntitySubscriberInterface, EventSubscriber, InsertEvent } from "typeorm";
import { Event } from "./event.entity";

@EventSubscriber()
export class EventAuditSubscriber implements EntitySubscriberInterface<Event> {
  listenTo() {
    return Event;
  }

  afterInsert(event: InsertEvent<Event>): void {
    console.log("inserted", event.entity.name);
  }
}
