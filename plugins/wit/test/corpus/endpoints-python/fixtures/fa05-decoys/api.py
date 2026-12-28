from fastapi import FastAPI
from fastapi import APIRouter as Router

api = FastAPI()
pets = Router(prefix="/pets")


@pets.get("/")
async def list_pets():
    return []


@pets.post("/")
async def add_pet(pet: dict):
    return pet


@pets.get("/{pet_id}")
async def get_pet(pet_id: int):
    return {}


api.include_router(pets)


@api.get("/")
async def index():
    return {"docs": "/docs"}


@api.trace("/debug")
async def trace():
    return None
