package com.example.jaxrs;

import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/users")
@Produces(MediaType.APPLICATION_JSON)
public class UserResource {

    private final UserStore store;

    public UserResource(UserStore store) {
        this.store = store;
    }

    @GET
    @Path("/{id}")
    public User get(@PathParam("id") long id) {
        return store.get(id);
    }

    @POST
    public User create(User user) {
        return store.save(user);
    }

    @DELETE
    @Path("/{id}")
    public void delete(@PathParam("id") long id) {
        store.delete(id);
    }
}
