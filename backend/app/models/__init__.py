from typing import Annotated, Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

Name = Annotated[str, Field(min_length=1, max_length=100)]
Count = Annotated[int, Field(strict=True, ge=0, le=1_000_000)]
Positive = Annotated[int, Field(strict=True, gt=0, le=1_000_000)]
Priority = Literal["Critical", "High", "Medium", "Low"]
Category = Literal[
    "Blankets", "Winter jackets", "Children's jackets", "Socks", "Gloves", "Thermal clothing"
]
Progress = Literal["Assigned", "In Transit", "Delivered"]


class Record(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        validate_by_name=True,
        validate_by_alias=True,
        serialize_by_alias=True,
        extra="forbid",
        str_strip_whitespace=True,
    )


class Entity(Record):
    id: Name


class Updated(Entity):
    updated_at: AwareDatetime


class Shelter(Updated):
    name: Name
    location: Name
    lat: float = Field(ge=-85, le=85)
    lng: float = Field(ge=-180, le=180)
    residents: Count
    blankets: Count
    children: Count
    elderly: Count
    priority: Priority
    status: Literal["Awaiting relief", "In progress", "Supplied"]

    @model_validator(mode="after")
    def validate_counts(self) -> Self:
        if self.children + self.elderly > self.residents:
            raise ValueError("Vulnerable resident counts exceed total residents")
        if (self.status == "Supplied") != (self.blankets >= self.residents):
            raise ValueError("Status does not match blanket need")
        return self


class Located(Entity):
    lat: float = Field(ge=-85, le=85)
    lng: float = Field(ge=-180, le=180)


class Warehouse(Located):
    name: Name
    location: Name


class InventoryItem(Updated):
    warehouse_id: Name
    category: Category
    on_hand: Count
    reserved: Count
    delivered: Count

    @model_validator(mode="after")
    def check_reserved(self) -> Self:
        if self.reserved > self.on_hand:
            raise ValueError("Reserved stock exceeds warehouse count")
        return self


class RequestedItem(Record):
    category: Category
    quantity: Positive


class ReliefRequest(Entity):
    shelter_id: Name
    people: Count
    existing: Count
    urgency: Priority
    language: Literal["English", "Hindi", "Telugu"]
    items: list[RequestedItem] = Field(min_length=1, max_length=6)
    notes: str = Field(max_length=1000)
    status: Literal["Open", "Superseded", "Fulfilled"]
    created_at: AwareDatetime

    @model_validator(mode="after")
    def distinct_items(self) -> Self:
        if len({i.category for i in self.items}) != len(self.items):
            raise ValueError("Duplicate category")
        return self


class Volunteer(Located):
    name: Name
    contact: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    capacity: Positive
    status: Literal["Available", "Unavailable"] | Progress


class Allocation(Updated):
    shelter_id: Name
    inventory_id: Name
    quantity: Positive
    status: Literal["Planned"] | Progress


class Delivery(Updated):
    allocation_id: Name
    volunteer_id: Name
    status: Progress | Literal["Cancelled"]


class ActivityEvent(Entity):
    created_at: AwareDatetime
    type: Literal["Request", "Inventory", "Delivery", "Shelter", "Allocation"]
    message: str = Field(min_length=1, max_length=500)


class WeatherForecast(Entity):
    date: AwareDatetime
    temperature: float
    low: float
    high: float
    condition: Name
    risk: Literal["High", "Moderate", "Low"]

    @model_validator(mode="after")
    def range_check(self) -> Self:
        if not self.low <= self.temperature <= self.high:
            raise ValueError("Temperature outside forecast range")
        return self
