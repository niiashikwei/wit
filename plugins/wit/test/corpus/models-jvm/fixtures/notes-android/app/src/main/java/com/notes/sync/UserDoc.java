package com.notes.sync;

import dev.morphia.annotations.Entity;
import dev.morphia.annotations.Id;
import org.bson.types.ObjectId;

@Entity("users")
public class UserDoc {

    @Id
    private ObjectId id;

    private String name;
}
