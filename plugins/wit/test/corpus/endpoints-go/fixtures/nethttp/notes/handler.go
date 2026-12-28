package notes

import (
	"encoding/json"
	"net/http"
)

type Handler struct {
	repo Repo
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /notes", h.list)
	mux.HandleFunc("POST   /notes", h.create)
	mux.HandleFunc("GET /notes/{id}", h.get)
	mux.HandleFunc("PUT /notes/{id}", h.update)
	mux.HandleFunc("DELETE /notes/{id}", h.delete)
	mux.HandleFunc("GET /notes/{id}/attachments/{file...}", h.attachment)
	mux.Handle("POST /notes/{id}/share", h.authed(http.HandlerFunc(h.share)))
	mux.HandleFunc("GET /search", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query().Get("q")
		json.NewEncoder(w).Encode(h.repo.Search(q))
	})
}

func (h *Handler) authed(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}
