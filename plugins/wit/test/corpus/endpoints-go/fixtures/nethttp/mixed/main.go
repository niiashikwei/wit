package main

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

func main() {
	engine := gin.New()
	engine.GET("/users", listUsers)
	engine.POST("/users", createUser)

	mux := http.NewServeMux()
	mux.Handle("/api/", http.StripPrefix("/api", engine))
	mux.HandleFunc("GET /healthz", healthz)
	mux.Handle("/metrics", promhttp.Handler())
	http.ListenAndServe(":8080", mux)
}
