from pony.orm import Database, Required

db = Database()


class Person(db.Entity):
    name = Required(str)
    age = Required(int)
