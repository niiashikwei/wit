package api

import (
	"net/http"
)

const (
	booksPath = "/books"
	bookPath  = booksPath + "/{isbn}"
)

type API struct {
	mux   *http.ServeMux
	store Store
}

func New(store Store) *API {
	a := &API{mux: http.NewServeMux(), store: store}
	a.routes()
	return a
}

func (a *API) routes() {
	a.mux.HandleFunc("GET "+booksPath, a.listBooks)
	a.mux.HandleFunc("POST "+booksPath, a.addBook)
	a.mux.HandleFunc("GET "+bookPath, a.getBook)
	a.mux.HandleFunc("DELETE "+bookPath, a.removeBook)
	a.mux.HandleFunc("POST "+bookPath+"/loans", a.lend)
	a.mux.HandleFunc("DELETE "+bookPath+"/loans/{loanID}", a.returnBook)

	admin := http.NewServeMux()
	admin.HandleFunc("GET /stats", a.stats)
	admin.HandleFunc("POST /reindex", a.reindex)
	a.mux.Handle("/admin/", http.StripPrefix("/admin", requireAdmin(admin)))

	a.mux.HandleFunc("GET api.example.com/status", a.status)
}

func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	a.mux.ServeHTTP(w, r)
}
