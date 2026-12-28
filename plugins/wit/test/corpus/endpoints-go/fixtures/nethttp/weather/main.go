package main

import (
	"net/http"
	"strings"
)

type forecastHandler struct{ svc *Service }

func (h forecastHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	city := strings.TrimPrefix(r.URL.Path, "/forecast/")
	h.svc.WriteForecast(w, city)
}

func register(mux *http.ServeMux, svc *Service) {
	mux.Handle("/forecast/", forecastHandler{svc: svc})
	mux.HandleFunc("GET /current/{city}", svc.Current)
	mux.HandleFunc("GET /alerts", svc.Alerts)
	mux.HandleFunc("POST /alerts/subscriptions", svc.Subscribe)
	mux.HandleFunc("DELETE /alerts/subscriptions/{id}", svc.Unsubscribe)
}

func main() {
	var mux http.ServeMux
	svc := NewService()
	register(&mux, svc)

	v2 := http.NewServeMux()
	register(v2, svc)
	mux.Handle("/v2/", http.StripPrefix("/v2", v2))

	http.ListenAndServe(":8000", &mux)
}
