package main

import (
	"encoding/json"
	"log"
	"net/http"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /todos", listTodos)
	mux.HandleFunc("POST /todos", createTodo)
	mux.HandleFunc("GET /todos/{id}", getTodo)
	mux.HandleFunc("PUT /todos/{id}", updateTodo)
	mux.HandleFunc("DELETE /todos/{id}", deleteTodo)
	mux.HandleFunc("PATCH /todos/{id}/done", markDone)
	mux.HandleFunc("GET /{$}", index)
	mux.Handle("GET /static/{path...}", http.StripPrefix("/static/", http.FileServer(http.Dir("web"))))

	log.Println("listening on :8080")
	log.Fatal(http.ListenAndServe(":8080", mux))
}

func getTodo(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	todo, ok := store.Get(id)
	if !ok {
		http.NotFound(w, r)
		return
	}
	json.NewEncoder(w).Encode(todo)
}
