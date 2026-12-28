package shortener

import (
	"net/http"
)

type App struct {
	mux  *http.ServeMux
	repo Repo
}

func (a *App) Routes() http.Handler {
	routes := []struct {
		pattern string
		h       http.HandlerFunc
	}{
		{"GET /links", a.list},
		{"POST /links", a.create},
	}
	for _, rt := range routes {
		a.mux.HandleFunc(rt.pattern, rt.h)
	}
	a.mux.HandleFunc("GET /{code}", a.redirect)
	a.mux.HandleFunc("GET /api/links/{code}/stats", a.stats)
	a.mux.HandleFunc("DELETE /api/links/{code}", a.remove)
	return a.mux
}

func (a *App) redirect(w http.ResponseWriter, r *http.Request) {
	link, err := a.repo.Find(r.PathValue("code"))
	if err != nil {
		http.Redirect(w, r, "/not-found", http.StatusFound)
		return
	}
	http.Redirect(w, r, link.URL, http.StatusMovedPermanently)
}
