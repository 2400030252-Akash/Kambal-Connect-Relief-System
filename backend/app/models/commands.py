from typing import Literal

from pydantic import Field, StrictBool

from app.models import Category, Count, Name, Positive, Priority, Record, RequestedItem
from app.services.priority import Weights


class ShelterChange(Record):
    name: Name | None = None
    location: Name | None = None
    lat: float | None = Field(default=None, ge=-85, le=85)
    lng: float | None = Field(default=None, ge=-180, le=180)
    residents: Count | None = None
    blankets: Count | None = None
    children: Count | None = None
    elderly: Count | None = None
    priority: Priority | None = None


class Receipt(Record):
    warehouse_id: Name
    category: Category
    on_hand: Positive
    reserved: Count = 0


class StockChange(Record):
    on_hand: Count | None = None
    reserved: Count | None = None
    warehouse_id: Name | None = None
    category: Category | None = None


class RequestInput(Record):
    original_message: str | None = Field(default=None, max_length=1000)
    confirmed: StrictBool | None = None
    shelter_id: Name
    location: Name | None = None
    people: Count
    existing: Count
    urgency: Priority
    language: Literal["English", "Telugu", "Hindi"]
    items: list[RequestedItem] = Field(min_length=1, max_length=6)
    notes: str = Field(max_length=1000, default="")


class RequestChange(Record):
    notes: str | None = Field(max_length=1000, default=None)
    urgency: Priority | None = None
    items: list[RequestedItem] | None = Field(default=None, min_length=1, max_length=6)
    people: Count | None = None
    existing: Count | None = None


class VolunteerChange(Record):
    status: Literal["Available", "Unavailable"] | None = None
    capacity: Positive | None = None
    lat: float | None = Field(default=None, ge=-85, le=85)
    lng: float | None = Field(default=None, ge=-180, le=180)


class Generate(Record):
    weights: Weights = Field(default_factory=Weights)
    categories: list[Category] | None = Field(default=None, min_length=1, max_length=6)


class Reason(Record):
    reason: str = Field(min_length=1, max_length=500)


class Override(Reason):
    allocation_id: Name
    inventory_id: Name | None = None
    volunteer_id: Name | None = None
    quantity: Positive | None = None
    priority: Priority | None = None
    cancel: StrictBool = False


class Claim(Record):
    volunteer_id: Name


class Resolve(Record):
    action: Literal["returned", "delivered"]
    reason: str = Field(min_length=1, max_length=500)


class Reset(Record):
    confirm: StrictBool
