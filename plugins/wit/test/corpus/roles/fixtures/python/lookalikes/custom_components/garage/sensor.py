from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.entity import Entity


class GarageDoorSensor(SensorEntity):
    _attr_name = "Garage door"


class GarageLight(Entity):
    _attr_should_poll = False
